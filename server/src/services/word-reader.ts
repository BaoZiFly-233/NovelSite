import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'

const WordExtractor = createRequire(import.meta.url)('word-extractor')
const document = await new WordExtractor().extract(Buffer.from(workerData))
const text: string = document.getBody()
if (Buffer.byteLength(text) > 6 * 1024 * 1024) throw new Error('正文过长')
parentPort?.postMessage(text)
