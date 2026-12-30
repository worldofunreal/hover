// hover-net: authoritative lockstep input relay for Hover.
//
// It relays inputs, it does not simulate. One thread per connection plus one
// tick thread at 50 Hz. The tick thread never touches a socket: it only pushes
// pre-encoded frames into a bounded per-slot channel, so a stalled or hostile
// client can delay its own delivery but cannot stall the room.

use std::collections::HashMap;
use std::env;
use std::io::{self, ErrorKind};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender, TryRecvError, TrySendError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::Value;
use tungstenite::{accept, Error as WsError, Message, WebSocket};

const TICK: Duration = Duration::from_millis(20);
const READ_POLL: Duration = Duration::from_millis(5);
const WRITE_TIMEOUT: Duration = Duration::from_millis(150);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const JOIN_TIMEOUT: Duration = Duration::from_secs(5);
const HOLD: Duration = Duration::from_millis(500);
const MAX_PLAYERS: usize = 8;
const OUT_CAP: usize = 8;
const MAX_DROPS: u32 = 20;
const MAX_TEXT: usize = 512;
const DEFAULT_ADDR: &str = "127.0.0.1:8787";

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

type Rooms = Arc<Mutex<HashMap<String, Arc<Mutex<Room>>>>>;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn retryable(e: &io::Error) -> bool {
    matches!(
        e.kind(),
        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
    )
}

struct Slot {
    id: String,
    q: [i16; 4],
    neutral: bool,
    last_rx: Instant,
    drops: u32,
    alive: Arc<AtomicBool>,
    tx: SyncSender<Message>,
}

struct Room {
    tick: u64,
    lesson: i64,
    count: i64,
    reset: bool,
    slots: Vec<Slot>,
}

impl Room {
    fn new() -> Room {
        Room {
            tick: 0,
            lesson: 0,
            count: 32,
            reset: false,
            slots: Vec::new(),
        }
    }
}

fn frame_json(r: &Room) -> String {
    let mut players = String::with_capacity(r.slots.len() * 40);
    for (i, p) in r.slots.iter().enumerate() {
        if i > 0 {
            players.push(',');
        }
        players.push_str(&format!(
            "{{\"id\":\"{}\",\"u\":[{},{},{},{}]}}",
            p.id, p.q[0], p.q[1], p.q[2], p.q[3]
        ));
    }
    format!(
        "{{\"t\":\"f\",\"tick\":{},\"players\":[{}],\"lesson\":{},\"count\":{}}}",
        r.tick, players, r.lesson, r.count
    )
}

fn push(p: &mut Slot, m: Message) {
    match p.tx.try_send(m) {
        Ok(()) => p.drops = 0,
        Err(TrySendError::Full(_)) => {
            p.drops += 1;
            if p.drops > MAX_DROPS {
                p.alive.store(false, Ordering::Relaxed);
            }
        }
        Err(TrySendError::Disconnected(_)) => p.alive.store(false, Ordering::Relaxed),
    }
}

fn tick_once(rooms: &Rooms) {
    let mut guard = lock(rooms);
    for room in guard.values() {
        let mut r = lock(room);
        r.slots.retain(|p| p.alive.load(Ordering::Relaxed));
        if r.slots.is_empty() {
            continue;
        }
        if r.reset {
            r.reset = false;
            r.tick = 0;
        } else {
            r.tick += 1;
        }
        // A silent client keeps its last input briefly, then goes neutral, so a
        // dropped peer stops moving instead of flying forever.
        for p in r.slots.iter_mut() {
            if !p.neutral && p.last_rx.elapsed() > HOLD {
                p.neutral = true;
                p.q = [0, 0, 0, 0];
            }
        }
        let frame = frame_json(&r);
        for p in r.slots.iter_mut() {
            push(p, Message::Text(frame.clone()));
        }
    }
    guard.retain(|_, r| !lock(r).slots.is_empty());
}

fn ticker(rooms: Rooms) {
    let mut next = Instant::now() + TICK;
    loop {
        tick_once(&rooms);
        let now = Instant::now();
        next += TICK;
        if next <= now {
            next = now + TICK;
        } else {
            thread::sleep(next - now);
        }
    }
}

fn q(v: f64) -> i16 {
    if !v.is_finite() {
        0
    } else {
        (v.max(-1.0).min(1.0) * 100.0).round() as i16
    }
}

fn parse_u(node: Option<&Value>) -> Option<[i16; 4]> {
    let n = node?;
    let mut out = [0i16; 4];
    match n {
        Value::Array(a) => {
            if a.len() != 4 {
                return None;
            }
            for (i, v) in a.iter().enumerate() {
                out[i] = q(v.as_f64()?);
            }
        }
        Value::Object(_) => {
            for (i, k) in ["gas", "yaw", "pitch", "roll"].iter().enumerate() {
                out[i] = q(n.get(*k)?.as_f64()?);
            }
        }
        _ => return None,
    }
    Some(out)
}

fn safe_room(raw: &str) -> Option<String> {
    let s = raw.trim().to_ascii_lowercase();
    if s.is_empty() || s.len() > 32 {
        return None;
    }
    if s.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Some(s)
    } else {
        None
    }
}

fn parse_join(text: &str) -> Option<String> {
    if text.len() > MAX_TEXT {
        return None;
    }
    let v: Value = serde_json::from_str(text).ok()?;
    if v.get("t")?.as_str()? != "j" {
        return None;
    }
    safe_room(v.get("r")?.as_str()?)
}

fn wait_join(ws: &mut WebSocket<TcpStream>) -> Option<String> {
    let end = Instant::now() + JOIN_TIMEOUT;
    while Instant::now() < end {
        match ws.read() {
            Ok(Message::Text(t)) => return parse_join(&t),
            Ok(Message::Binary(b)) => return parse_join(&String::from_utf8_lossy(&b)),
            Ok(Message::Close(_)) => return None,
            Ok(_) => {}
            Err(WsError::Io(e)) if retryable(&e) => {}
            Err(_) => return None,
        }
    }
    None
}

fn reject(ws: &mut WebSocket<TcpStream>, why: &str) {
    let _ = ws.write(Message::Text(format!(
        "{{\"t\":\"x\",\"why\":\"{}\"}}",
        why
    )));
    let _ = ws.flush();
    let _ = ws.close(None);
}

fn on_text(text: &str, room: &Arc<Mutex<Room>>, id: &str) {
    if text.len() > MAX_TEXT {
        return;
    }
    let v: Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(_) => return,
    };
    match v.get("t").and_then(Value::as_str).unwrap_or("") {
        "i" => {
            if let Some(q) = parse_u(v.get("u")) {
                let mut r = lock(room);
                if let Some(p) = r.slots.iter_mut().find(|p| p.id == id) {
                    p.q = q;
                    p.neutral = false;
                    p.last_rx = Instant::now();
                }
            }
        }
        "c" => {
            let lesson = v
                .get("lesson")
                .and_then(Value::as_i64)
                .unwrap_or(0)
                .clamp(0, 7);
            let count = v
                .get("count")
                .and_then(Value::as_i64)
                .unwrap_or(0)
                .clamp(32, 1_000_000);
            let mut r = lock(room);
            r.lesson = lesson;
            r.count = count;
            r.tick = 0;
            r.reset = true;
        }
        _ => {}
    }
}

fn handle(stream: TcpStream, rooms: Rooms) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let ctl = match stream.try_clone() {
        Ok(c) => c,
        Err(_) => return,
    };
    let mut ws = match accept(stream) {
        Ok(w) => w,
        Err(_) => return,
    };
    let _ = ctl.set_read_timeout(Some(READ_POLL));

    let name = match wait_join(&mut ws) {
        Some(n) => n,
        None => {
            reject(&mut ws, "bad");
            return;
        }
    };

    let id = format!("{:06x}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
    let (tx, rx) = mpsc::sync_channel::<Message>(OUT_CAP);
    let alive = Arc::new(AtomicBool::new(true));
    let welcome = format!("{{\"t\":\"w\",\"id\":\"{}\",\"room\":\"{}\"}}", id, name);
    if tx.try_send(Message::Text(welcome)).is_err() {
        return;
    }

    let joined = {
        let mut guard = lock(&rooms);
        let room = guard
            .entry(name)
            .or_insert_with(|| Arc::new(Mutex::new(Room::new())))
            .clone();
        let mut r = lock(&room);
        r.slots.retain(|p| p.alive.load(Ordering::Relaxed));
        if r.slots.len() >= MAX_PLAYERS {
            None
        } else {
            r.slots.push(Slot {
                id: id.clone(),
                q: [0, 0, 0, 0],
                neutral: false,
                last_rx: Instant::now(),
                drops: 0,
                alive: alive.clone(),
                tx: tx.clone(),
            });
            r.slots.sort_by(|a, b| a.id.cmp(&b.id));
            r.reset = true;
            Some(room.clone())
        }
    };
    drop(tx);

    let room = match joined {
        Some(r) => r,
        None => {
            reject(&mut ws, "full");
            return;
        }
    };

    let mut dead = false;
    while !dead && alive.load(Ordering::Relaxed) {
        let mut wrote = 0usize;
        for _ in 0..OUT_CAP {
            match rx.try_recv() {
                Ok(m) => {
                    if ws.write(m).is_err() {
                        dead = true;
                        break;
                    }
                    wrote += 1;
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => {
                    dead = true;
                    break;
                }
            }
        }
        if dead {
            break;
        }
        if wrote > 0 && ws.flush().is_err() {
            break;
        }
        match ws.read() {
            Ok(Message::Text(t)) => on_text(&t, &room, &id),
            Ok(Message::Binary(b)) => {
                let t = String::from_utf8_lossy(&b);
                on_text(&t, &room, &id);
            }
            Ok(Message::Close(_)) => dead = true,
            Ok(_) => {}
            Err(WsError::Io(e)) if retryable(&e) => {}
            Err(_) => dead = true,
        }
    }

    alive.store(false, Ordering::Relaxed);
    let _ = ws.close(None);
}

fn main() {
    let addr = env::var("HOVER_NET_ADDR").unwrap_or_else(|_| DEFAULT_ADDR.to_string());
    let listener = match TcpListener::bind(&addr) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("hover-net: cannot bind {}: {}", addr, e);
            std::process::exit(1);
        }
    };
    let rooms: Rooms = Arc::new(Mutex::new(HashMap::new()));
    thread::spawn({
        let rooms = Arc::clone(&rooms);
        move || ticker(rooms)
    });
    println!(
        "hover-net relay on ws://{} (50 Hz, max {} players per room)",
        addr, MAX_PLAYERS
    );

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let rooms = Arc::clone(&rooms);
                let _ = thread::Builder::new()
                    .name("hover-conn".to_string())
                    .stack_size(128 * 1024)
                    .spawn(move || handle(stream, rooms));
            }
            Err(e) => {
                eprintln!("hover-net: accept failed: {}", e);
                thread::sleep(Duration::from_millis(20));
            }
        }
    }
}
