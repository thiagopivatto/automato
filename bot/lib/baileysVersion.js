/**
 * Versão do WA Web — busca direto do WhatsApp Web (fetchLatestWaWebVersion),
 * com cache em disco para boot rápido e invalidação automática em erro 405.
 */
import fs from 'fs-extra'
import path from 'node:path'
import { fetchLatestWaWebVersion, fetchLatestBaileysVersion } from '@whiskeysockets/baileys'
import { caminhoDados } from './caminhos.js'

const CACHE = caminhoDados('baileys-version-cache.json')
const TTL_MS = 6 * 60 * 60 * 1000
const FALLBACK = [2, 3000, 1056633114]
const ONLINE_MS = 5000

function compararVersao(a, b) {
    for (let i = 0; i < 3; i++) {
        const diff = (Number(a?.[i]) || 0) - (Number(b?.[i]) || 0)
        if (diff !== 0) return diff
    }
    return 0
}

async function lerCache() {
    try {
        if (!(await fs.pathExists(CACHE))) return null
        const cached = await fs.readJson(CACHE)
        if (cached?.version?.length === 3) {
            // Descarta automaticamente versões em cache mais antigas que o FALLBACK conhecido
            if (compararVersao(cached.version, FALLBACK) < 0) {
                return null
            }
            const fresh = Date.now() - (cached.ts || 0) < TTL_MS
            return { version: cached.version, fresh, ts: cached.ts || 0 }
        }
    } catch {
        /* */
    }
    return null
}

async function salvarCache(version) {
    try {
        await fs.ensureDir(path.dirname(CACHE))
        await fs.writeJson(CACHE, { version, ts: Date.now() }, { spaces: 0 })
    } catch {
        /* */
    }
}

export async function invalidarCacheVersaoWaWeb() {
    try {
        if (await fs.pathExists(CACHE)) {
            await fs.remove(CACHE)
        }
    } catch {
        /* */
    }
}

async function buscarOnline() {
    // 1) Fonte primária: direto do WhatsApp Web (sw.js) — sempre atualizada
    try {
        const wa = await Promise.race([
            fetchLatestWaWebVersion(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ONLINE_MS))
        ])
        if (wa?.isLatest && wa?.version?.length === 3) {
            await salvarCache(wa.version)
            return wa.version
        }
    } catch {
        /* cai para fallback */
    }

    // 2) Fallback: Defaults do repo Baileys no GitHub (só se >= FALLBACK)
    const bail = await Promise.race([
        fetchLatestBaileysVersion(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ONLINE_MS))
    ])
    if (bail?.version?.length === 3 && compararVersao(bail.version, FALLBACK) >= 0) {
        await salvarCache(bail.version)
        return bail.version
    }
    return null
}

function refreshBackground() {
    buscarOnline().catch((err) => {
        console.log(`[boot] refresh versão WA (bg) falhou (${err?.message || err})`)
    })
}

export async function obterVersaoWaWeb({ forcarOnline = false } = {}) {
    if (!forcarOnline) {
        const cached = await lerCache()
        if (cached?.version) {
            if (!cached.fresh) refreshBackground()
            return { version: cached.version, fromCache: true }
        }
    }

    try {
        const version = await buscarOnline()
        if (version) return { version, fromCache: false }
    } catch (err) {
        console.log(`[boot] fetch versão WA falhou (${err?.message || err})`)
    }

    return { version: FALLBACK, fromCache: false }
}
