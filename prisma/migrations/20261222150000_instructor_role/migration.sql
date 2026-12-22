-- A third role: an instructor who signs in to see their own classes.
-- On its own, because PostgreSQL does not let a new enum value be used in the transaction that adds it (the next migration uses it).
ALTER TYPE "Role" ADD VALUE 'INSTRUCTOR';
