use crate::error::{Error, Result};
use serde::{Deserialize, Serialize};
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Column {
    pub title: String,
    #[serde(default)]
    pub body: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Slide {
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub bullets: Vec<String>,
    #[serde(default)]
    pub columns: Vec<Column>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub image_asset_id: Option<String>,
    #[serde(default)]
    pub image_alt: String,
    #[serde(default = "layout")]
    pub layout: String,
}
fn layout() -> String {
    "content".into()
}
pub fn validate(slides: &[Slide]) -> Result<()> {
    if slides.is_empty() || slides.len() > 100 {
        return Err(Error::bad("Presentations need 1–100 slides"));
    }
    for s in slides {
        if s.title.trim().is_empty()
            || s.title.len() > 200
            || s.body.len() > 4000
            || s.notes.len() > 4000
            || s.image_alt.len() > 500
            || s.bullets.len() > 12
            || s.bullets.iter().any(|b| b.len() > 1000)
            || s.columns.len() > 3
            || s.columns
                .iter()
                .any(|c| c.title.len() > 200 || c.body.len() > 2000)
        {
            return Err(Error::bad("Slide content exceeds presentation limits"));
        }
        if !["cover", "content", "columns", "image"].contains(&s.layout.as_str()) {
            return Err(Error::bad(
                "Slide layout must be cover, content, columns, or image",
            ));
        }
        if let Some(id) = &s.image_asset_id {
            crate::store::uuid(id)?;
        }
        if s.layout == "image" && (s.image_asset_id.is_none() || s.image_alt.trim().is_empty()) {
            return Err(Error::bad(
                "Image slides need an uploaded image asset ID and alt text",
            ));
        }
    }
    Ok(())
}
pub fn source(slides: &[Slide]) -> Result<String> {
    validate(slides)?;
    Ok(format!(
        "const slides={};\n{}",
        serde_json::to_string(slides)?,
        include_str!("../web/presentation.jsx")
    ))
}
pub const CSS: &str = include_str!("../web/presentation.css");
