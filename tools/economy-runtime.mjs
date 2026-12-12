// Native Node I/O stays in a small JavaScript adapter; engine research remains
// checked TypeScript without adding Node globals/types to the browser project.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export const cliArguments=process.argv
/** @param {string} path */
export const readJsonFile=path=>JSON.parse(readFileSync(path,'utf8'))
/** @param {string} path @param {unknown} value @param {number|undefined} [space] */
export const writeJsonFile=(path,value,space)=>writeFileSync(path,JSON.stringify(value,null,space))
/** @param {unknown} value */
export const sha256Json=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
/** @param {string} url */
export const isMainModule=url=>Boolean(process.argv[1]&&url===pathToFileURL(process.argv[1]).href)
