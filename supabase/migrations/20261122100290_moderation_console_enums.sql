-- ============================================================================
-- Phase 8a review reason. Separate file: an enum value added in a transaction
-- cannot be used until it commits, and 20261122100300_moderation_console.sql
-- uses it (PGlite applies each migration file in one transaction).
-- ============================================================================
alter type moderation.review_reason add value if not exists 'admin_request'; -- an admin's "send media for review" (plan §3.4)
