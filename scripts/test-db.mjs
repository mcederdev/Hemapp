// Kör alla databasändringar i en tom, tillfällig Postgres och provar att återställa en säkerhetskopia i en annan tom.
// Rör aldrig den riktiga databasen. Kräver Postgres på datorn (PG_BIN pekar ut mappen med initdb och pg_ctl).
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { EXPORT_TABLES } from '../src/lib/exportTables.js'
import { restoreSql, LEGACY } from './restore-backup.mjs'

const bin = process.env.PG_BIN || '/usr/lib/postgresql/16/bin'
const dir = mkdtempSync('/tmp/hemapp-db-')
chmodSync(dir, 0o777)
const env = { ...process.env, PGHOST: dir, PGPORT: '54329', PGUSER: 'postgres', PGDATABASE: 'postgres' }
// Postgres vägrar köra som root, då körs servern som användaren postgres
const server = (cmd, ...args) => (userInfo().uid === 0 ? execFileSync('runuser', ['-u', 'postgres', '--', `${bin}/${cmd}`, ...args], { stdio: 'pipe' }) : execFileSync(`${bin}/${cmd}`, args, { stdio: 'pipe' }))
const sql = (db, input) => execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-qXAt', '-d', db, '-f', '-'], { input, env, encoding: 'utf8', maxBuffer: 1e9, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

function migrate(db) {
  sql('postgres', `create database ${db}`)
  sql(db, file('tests/db/supabase-stub.sql'))
  for (const f of readdirSync(new URL('../supabase/migrations', import.meta.url)).sort()) {
    // Tilläggen finns bara i Supabase, stubben har funktionerna som används
    try { sql(db, file(`supabase/migrations/${f}`).replace(/^create extension if not exists (pg_cron|pg_net).*$/gm, '')) } catch (e) { throw new Error(`${f}: ${e.stderr}`) }
  }
  sql(db, file('tests/db/accounts.sql'))
}
// Samma form som servern sparar
const TABLES = EXPORT_TABLES.filter((t) => !LEGACY.includes(t))
const dump = (db) => Object.fromEntries(TABLES.map((t) => [t, JSON.parse(sql(db, `select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.${t} x`))]))

server('initdb', '-D', `${dir}/db`, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8')
server('pg_ctl', '-D', `${dir}/db`, '-w', '-o', `-k ${dir} -p 54329 -c listen_addresses=''`, '-l', `${dir}/log`, 'start')
try {
  migrate('a')
  console.log('✓ alla databasändringar går att köra från början')
  sql('a', file('tests/db/family.sql'))
  const before = dump('a')
  const empty = TABLES.filter((t) => !before[t].length)
  if (empty.length) throw new Error(`Testfamiljen saknar rader i: ${empty.join(', ')}`)
  migrate('b')
  const back = restoreSql(before)
  writeFileSync(`${dir}/aterstall.sql`, back)
  sql('b', back)
  sql('b', back) // en gång till ska inte ändra något
  const after = dump('b')
  for (const t of TABLES) if (JSON.stringify(before[t]) !== JSON.stringify(after[t])) throw new Error(`${t} blev inte likadan efter återställningen`)
  console.log(`✓ säkerhetskopian återställs exakt (${TABLES.length} tabeller)`)
  sql('a', file('tests/db/rules.sql'))
  console.log('✓ behörigheterna för barnets uppgifter')
} catch (e) {
  console.error(e.stderr ? String(e.stderr) : e.message)
  process.exitCode = 1
} finally {
  server('pg_ctl', '-D', `${dir}/db`, '-m', 'fast', 'stop')
}
