//! Connection setup only. File bytes and message contents never pass through this service.

mod discovery;
mod hub;
mod network;
mod protocol;
pub mod secure_signal;
mod server;
mod tls;

pub use discovery::{Discovery, NearbyDevice};
pub use protocol::Device;
pub use server::{LocalService, RuntimeInfo};
