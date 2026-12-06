//! Connection setup only. File bytes and message contents never pass through this service.

mod hub;
mod network;
mod protocol;
mod server;

pub use server::{LocalService, RuntimeInfo};
