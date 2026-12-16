// Vue reads NODE_ENV on import. Keep uploaded packages identical in dev and release builds.
process.env.NODE_ENV = 'production'
const { buildApps } = await import('./bundles.ts')

await buildApps(process.argv.includes('--dev'))
