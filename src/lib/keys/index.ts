/**
 * The app's real key store: encrypted values in data/pix60.db, encryption key in data/.secret.
 * Everything that needs an API key imports from here.
 */
import path from 'node:path'
import { db } from '../db/client.ts'
import { createCrypto } from './crypto.ts'
import { createKeyStore } from './store.ts'

const crypto = createCrypto(path.join(process.cwd(), 'data'))
const store = createKeyStore({ db, crypto, env: process.env })

export const getKey = store.getKey.bind(store)
export const requireKey = store.requireKey.bind(store)
export const setKey = store.setKey.bind(store)
export const clearKey = store.clearKey
export const listKeyStatus = store.listKeyStatus

/** True when all three Cloudinary values are set (needed to publish to Instagram / store uploads). */
export function hasCloudinary(): boolean {
  return !!(getKey('CLOUDINARY_CLOUD_NAME') && getKey('CLOUDINARY_API_KEY') && getKey('CLOUDINARY_API_SECRET'))
}

/** Pass straight to cloudinary.config(). */
export function cloudinaryCreds() {
  return {
    cloud_name: getKey('CLOUDINARY_CLOUD_NAME'),
    api_key: getKey('CLOUDINARY_API_KEY'),
    api_secret: getKey('CLOUDINARY_API_SECRET'),
  }
}

/** Encrypt/decrypt OAuth tokens kept in social_connections. */
export const encrypt = crypto.encrypt
export const decrypt = crypto.decrypt
/** Stable per-install secret for hashing salts and session HMACs. */
export const appSecret = crypto.appSecret
