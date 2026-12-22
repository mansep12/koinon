//! Integration tests: the four contracts working together.
//!
//! - `lifecycle`: what an assembly can do.
//! - `rejections`: what it refuses, each with its error code.
//! - `authorization`: who has to sign what, and what nobody can do.
//! - `factory`: creating assemblies from the compiled contracts.
#![cfg(test)]

mod authorization;
mod common;
mod factory;
mod lifecycle;
mod rejections;
