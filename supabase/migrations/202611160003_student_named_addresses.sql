-- Griffith issues both student-number and named student addresses. Only trust
-- the username on the verified Azure identity, never editable user metadata or
-- the email claim alone. Keep the tenant, issuer and object-ID checks unchanged.
create or replace function club_private.student_identity() returns jsonb
language sql stable security definer set search_path = '' as $$
  select i.identity_data from auth.identities i
  where i.user_id = (select auth.uid()) and i.provider = 'azure'
    and i.identity_data->>'iss' = 'https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
    and i.identity_data->'custom_claims'->>'tid' = '5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
    and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$'
  limit 1;
$$;
