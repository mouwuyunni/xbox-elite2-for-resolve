//! Platform-independent profile and mapping engine.
#![allow(dead_code, reason = "The platform adapter is added in Phase 1-B.")]

pub(crate) mod machine;
pub(crate) mod profile;
pub(crate) mod runtime;
mod trigger;
