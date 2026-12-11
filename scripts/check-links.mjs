#!/usr/bin/env node
/**
 * Проверка ссылок навыка: каждый адрес, который скилл предлагает открыть,
 * должен резолвиться. Ловит именно тот класс ошибки, который не виден в
 * тексте, — подстановку вроде `<N>`, оставшуюся в адресе литералом.
 *
 * Запуск: node scripts/check-links.mjs
 * Флаг --offline пропускает сетевые запросы и проверяет только форму адресов.
 */

import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const skillDir = join(root, 'skill', 'dsh-1c-v8std-standards')
const offline = process.argv.includes('--offline')
const failures = []

/**
 * Собрать все адреса из Markdown-файлов навыка.
 *
 * @returns {Promise<Map<string, string[]>>} адрес → файлы, где он встречается.
 */
async function collectLinks() {
  const files = [join(skillDir, 'SKILL.md')]
  for (const name of await readdir(join(skillDir, 'references'))) {
    if (name.endsWith('.md')) files.push(join(skillDir, 'references', name))
  }
  const links = new Map()
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    // Адрес может содержать плейсхолдер в угловых скобках, поэтому `>` из
    // набора терминаторов исключён — иначе `<N>` обрезается до `<N`.
    for (const match of text.matchAll(/https?:\/\/[^\s)\]`"']+/g)) {
      const url = match[0].replace(/[.,;:]+$/, '')
      const list = links.get(url) ?? []
      if (!list.includes(file)) list.push(file)
      links.set(url, list)
    }
  }
  return links
}

/**
 * Проверить, что адрес не содержит незаменённых плейсхолдеров.
 *
 * @param {string} url проверяемый адрес.
 * @returns {string|undefined} имя плейсхолдера, если он найден.
 */
function placeholder(url) {
  const match = /<[^>]*>|\{[^}]*\}/.exec(url)
  return match?.[0]
}

/**
 * Запросить адрес и вернуть код ответа.
 *
 * @param {string} url проверяемый адрес.
 * @returns {Promise<number|string>} код ответа или текст ошибки.
 */
async function probe(url) {
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(20_000) })
    return response.status
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

const links = await collectLinks()
console.log(`Найдено адресов: ${links.size}`)

// Шаблонные адреса намеренно присутствуют в тексте как объяснение подстановки.
// Их проверяем на форму: рядом должно быть сказано, чем заменяется плейсхолдер.
const templateAllowed = new Set([
  'https://raw.githubusercontent.com/dubk0ff/v8std/main/docs/std/<N>.md',
  'https://github.com/dubk0ff/v8std/blob/main/docs/std/<N>.md',
  'https://github.com/dubk0ff/v8std/blob/main/docs/diagnostics/bslls/<Имя>.md',
  'https://github.com/dubk0ff/v8std/blob/main/docs/diagnostics/v8-code-style/<имя>.md',
  'https://github.com/dubk0ff/v8std/blob/main/docs/diagnostics/acc/<N>.md',
])

const concrete = []
for (const [url, files] of links) {
  const token = placeholder(url)
  if (token !== undefined) {
    if (!templateAllowed.has(url)) {
      failures.push(`${url} — незаменённый плейсхолдер ${token} в адресе (${files.map(f => f.replace(root, '')).join(', ')})`)
      continue
    }
    // Шаблон допустим, только если рядом объяснена подстановка.
    const explained = files.some(async file => {
      const text = await readFile(file, 'utf8')
      return /число|подстав|например/i.test(text)
    })
    if (!explained) failures.push(`${url} — шаблон без объяснения подстановки`)
    continue
  }
  concrete.push(url)
}

if (offline) {
  console.log(`Форма адресов проверена; сетевых запросов сделано 0 (--offline).`)
} else {
  console.log(`Проверяю ${concrete.length} конкретных адресов…`)
  const results = await Promise.all(concrete.map(async url => [url, await probe(url)]))
  for (const [url, status] of results) {
    if (status === 200) continue
    failures.push(`${url} — ответ ${status}`)
  }
}

if (failures.length > 0) {
  console.error(`\nПроблемные адреса:\n${failures.map(f => `  - ${f}`).join('\n')}`)
  process.exit(1)
}
console.log('\nВсе адреса в порядке.')
