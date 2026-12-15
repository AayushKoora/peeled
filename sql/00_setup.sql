-- 00_setup.sql — paste into the Supabase SQL editor (dev project, then prod project). Never edit after shipping.
create schema if not exists extensions;
create extension if not exists citext   with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- New functions must not be callable from the browser by default.
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
