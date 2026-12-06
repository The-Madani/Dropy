//! Direct peer traffic only. The connection coordinator never sees these bytes.

mod identity;
mod peer;
mod signal;

pub use identity::Identity;
pub use peer::{Event, Message, Peer, MAX_FRAME_SIZE, QUEUE_CAPACITY};
pub use signal::Signal;

pub type Result<T> = std::result::Result<T, String>;
