# 19-m1596-applied: live readback by the integrator

m1596 is CONFIRMED live. The integrator read this on 2026-12-31 and relayed it to the INT lane. The lane read no database.

Query (supabase_migrations.schema_migrations, project hrvaqgvukzxfskkcrwbt):

    SELECT version, name FROM supabase_migrations.schema_migrations WHERE version = '20261229120349';

Readback:

    version        | name
    20261229120349 | m1596_no_ai_seat_may_approve_a_support_grant

The query text above is the lane's rendering of that readback; the integrator gave the table, the version and the name.

Earlier record (from the apply, commit f2995deec and the migration's line 1): function md5 after apply
7f29454376d2b6047c59a643261eba7c. The sha256 of the SQL sent at apply was not recorded.
