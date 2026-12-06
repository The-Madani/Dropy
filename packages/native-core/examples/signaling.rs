use dropy_core::LocalService;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let service = LocalService::start().await?;
    println!("{}", serde_json::to_string(service.info())?);
    tokio::signal::ctrl_c().await?;
    Ok(())
}
