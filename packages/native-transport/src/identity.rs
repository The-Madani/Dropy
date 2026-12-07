use std::sync::Arc;

use rcgen::{generate_simple_self_signed, CertifiedKey};
use rustls::{
    pki_types::{CertificateDer, PrivatePkcs8KeyDer},
    server::WebPkiClientVerifier,
    ClientConfig, RootCertStore, ServerConfig,
};
use sha2::{Digest, Sha256};

use crate::Result;

// Ring keeps this prototype on one crypto backend. Rustls 0.23.48
// deprecates this factory for lacking post-quantum groups, not for a TLS flaw.
// Keep that limitation explicit while the cross-platform transport is validated.
#[allow(deprecated)]
fn provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

pub struct Identity {
    pub(crate) certificate: CertificateDer<'static>,
    key: Vec<u8>,
}

impl Identity {
    pub fn new() -> Result<Self> {
        let CertifiedKey { cert, signing_key } =
            generate_simple_self_signed(vec!["dropy.local".into()])
                .map_err(|error| error.to_string())?;
        Ok(Self {
            certificate: cert.der().clone(),
            key: signing_key.serialize_der(),
        })
    }

    pub fn certificate_der(&self) -> &[u8] {
        self.certificate.as_ref()
    }

    pub fn coordinator_server_config(&self) -> Result<ServerConfig> {
        let mut config = ServerConfig::builder_with_provider(provider())
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|error| error.to_string())?
            .with_no_client_auth()
            .with_single_cert(
                vec![self.certificate.clone()],
                PrivatePkcs8KeyDer::from(self.key.clone()).into(),
            )
            .map_err(|error| error.to_string())?;
        config.alpn_protocols = vec![b"http/1.1".to_vec()];
        Ok(config)
    }

    pub fn coordinator_client_config(certificate: &[u8]) -> Result<ClientConfig> {
        let mut roots = RootCertStore::empty();
        roots
            .add(CertificateDer::from(certificate.to_vec()))
            .map_err(|error| error.to_string())?;
        let mut config = ClientConfig::builder_with_provider(provider())
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|error| error.to_string())?
            .with_root_certificates(roots)
            .with_no_client_auth();
        config.alpn_protocols = vec![b"http/1.1".to_vec()];
        config.enable_early_data = false;
        Ok(config)
    }

    pub(crate) fn client_config(&self, peer: &[u8]) -> Result<ClientConfig> {
        let mut roots = RootCertStore::empty();
        roots
            .add(CertificateDer::from(peer.to_vec()))
            .map_err(|error| error.to_string())?;
        let mut config = ClientConfig::builder_with_provider(provider())
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|error| error.to_string())?
            .with_root_certificates(roots)
            .with_client_auth_cert(
                vec![self.certificate.clone()],
                PrivatePkcs8KeyDer::from(self.key.clone()).into(),
            )
            .map_err(|error| error.to_string())?;
        config.alpn_protocols = vec![b"dropy-v1".to_vec()];
        config.enable_early_data = false;
        Ok(config)
    }

    pub(crate) fn server_config(&self, peer: &[u8]) -> Result<ServerConfig> {
        let provider = provider();
        let mut roots = RootCertStore::empty();
        roots
            .add(CertificateDer::from(peer.to_vec()))
            .map_err(|error| error.to_string())?;
        let verifier =
            WebPkiClientVerifier::builder_with_provider(Arc::new(roots), provider.clone())
                .build()
                .map_err(|error| error.to_string())?;
        let mut config = ServerConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|error| error.to_string())?
            .with_client_cert_verifier(verifier)
            .with_single_cert(
                vec![self.certificate.clone()],
                PrivatePkcs8KeyDer::from(self.key.clone()).into(),
            )
            .map_err(|error| error.to_string())?;
        config.alpn_protocols = vec![b"dropy-v1".to_vec()];
        config.max_early_data_size = 0;
        Ok(config)
    }

    pub(crate) fn verification(&self, peer: &[u8]) -> String {
        let mut fingerprints = [
            Sha256::digest(self.certificate.as_ref()),
            Sha256::digest(peer),
        ];
        fingerprints.sort();
        let mut hash = Sha256::new();
        hash.update(b"Dropy native TLS verification v1\0");
        for fingerprint in fingerprints {
            hash.update(fingerprint);
        }
        let digest = hash.finalize();
        let code =
            u32::from_be_bytes(digest[..4].try_into().expect("SHA-256 has 32 bytes")) % 1_000_000;
        let code = format!("{code:06}");
        format!("{} {}", &code[..3], &code[3..])
    }
}
