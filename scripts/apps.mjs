import { buildApps } from './bundles.ts'

await buildApps(process.argv.includes('--dev'))
