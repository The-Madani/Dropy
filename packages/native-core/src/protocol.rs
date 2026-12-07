use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

pub const PROTOCOL_VERSION: u8 = 1;
pub const MAX_MESSAGE_BYTES: usize = 64 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceKind {
    Desktop,
    Laptop,
    Phone,
    Tablet,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Device {
    pub id: Uuid,
    pub name: String,
    pub kind: DeviceKind,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum ClientMessage {
    Hello {
        version: u8,
        name: String,
        kind: DeviceKind,
        resume: Option<String>,
        discoverable: bool,
    },
    Invite,
    Join {
        credential: String,
    },
    Request {
        target: Uuid,
    },
    Answer {
        request_id: Uuid,
        accept: bool,
    },
    Signal {
        target: Uuid,
        data: Value,
    },
    Disconnect {
        target: Uuid,
    },
    Update {
        name: String,
        discoverable: bool,
    },
}

impl ClientMessage {
    pub fn parse(text: &str) -> Result<Self, &'static str> {
        if text.len() > MAX_MESSAGE_BYTES {
            return Err("The connection message is too large.");
        }

        let mut message: Self =
            serde_json::from_str(text).map_err(|_| "Invalid connection message.")?;

        match &mut message {
            Self::Hello {
                version,
                name,
                resume,
                ..
            } => {
                if *version != PROTOCOL_VERSION {
                    return Err("Unsupported Dropy protocol version.");
                }
                validate_name(name)?;
                if resume.as_ref().is_some_and(|token| token.len() > 128) {
                    return Err("Invalid session token.");
                }
            }
            Self::Update { name, .. } => validate_name(name)?,
            Self::Join { credential } if !(6..=128).contains(&credential.len()) => {
                return Err("Invalid pairing code.");
            }
            _ => {}
        }

        Ok(message)
    }
}

fn validate_name(name: &mut String) -> Result<(), &'static str> {
    *name = name.trim().to_owned();
    // Match JavaScript string length, including names with supplementary characters.
    if name.is_empty() || name.encode_utf16().count() > 48 {
        return Err("Device names must contain 1 to 48 characters.");
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum ServerMessage {
    Welcome {
        device: Device,
        resume: String,
        discovery: bool,
    },
    Devices {
        devices: Vec<Device>,
    },
    Invite {
        token: String,
        code: String,
        expires: u64,
    },
    Request {
        request_id: Uuid,
        device: Device,
    },
    Requested {
        device: Device,
    },
    Paired {
        device: Device,
        initiator: bool,
    },
    Signal {
        from: Uuid,
        data: Value,
    },
    Disconnected {
        id: Uuid,
    },
    Error {
        message: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_versions_names_and_pairing_bounds() {
        let hello = r#"{"type":"hello","version":1,"name":" My phone ","kind":"phone","discoverable":true}"#;
        assert!(
            matches!(ClientMessage::parse(hello), Ok(ClientMessage::Hello { name, .. }) if name == "My phone")
        );
        assert!(ClientMessage::parse(&hello.replace("\"version\":1", "\"version\":2")).is_err());
        assert!(ClientMessage::parse(&hello.replace(" My phone ", &"x".repeat(49))).is_err());
        assert!(ClientMessage::parse(r#"{"type":"join","credential":"123"}"#).is_err());
        assert!(ClientMessage::parse(&"x".repeat(MAX_MESSAGE_BYTES + 1)).is_err());
    }

    #[test]
    fn preserves_javascript_message_field_names() {
        let message = ServerMessage::Request {
            request_id: Uuid::nil(),
            device: Device {
                id: Uuid::nil(),
                name: "Phone".into(),
                kind: DeviceKind::Phone,
            },
        };
        let value = serde_json::to_value(message).unwrap();
        assert_eq!(value["type"], "request");
        assert_eq!(value["requestId"], Uuid::nil().to_string());
        assert!(value.get("request_id").is_none());
    }
}
