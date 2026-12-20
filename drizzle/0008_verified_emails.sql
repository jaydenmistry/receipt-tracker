-- Everyone here joined through an invite or was added by an admin, both for one exact address.
-- Without this, "Continue with Google" refuses to attach to the account they already have.
UPDATE "user" SET "email_verified" = true;
