const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migrationPath = path.join(__dirname, '20261220235040_publishing_connection_limits.sql');
const migration = fs.readFileSync(migrationPath, 'utf8');

test('publishing connection migration stores independent limits for each plan', () => {
    assert.match(migration, /when 'pro' then '\{"naver_blog": 3, "wordpress_site": 3\}'::jsonb/i);
    assert.match(migration, /when 'ultra' then '\{"naver_blog": 5, "wordpress_site": 5\}'::jsonb/i);
    assert.match(migration, /else '\{"naver_blog": 1, "wordpress_site": 1\}'::jsonb/i);
    assert.match(migration, /alter column publishing_connection_limits set not null/i);
});

test('license status RPC selects and returns the Supabase connection policy', () => {
    assert.match(migration, /features, publishing_connection_limits\s+into[\s\S]+v_connection_limits/i);
    assert.match(migration, /'publishing_connection_limits', coalesce\(v_connection_limits, '\{\}'::jsonb\)/i);
});
