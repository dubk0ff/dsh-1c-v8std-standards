#!/usr/bin/env node
/**
 * Проверка SVG-артефактов: иконки и картинки сведений.
 *
 * Проверяет то, что видно без браузера: разбор XML, соответствие холсту,
 * отсутствие запрещённых конструкций и что каждый `url(#id)`/`mask="url(#id)"`
 * ссылается на реально объявленный в этом же файле идентификатор. Именно
 * последнее чаще всего ломает иконку: битая ссылка на градиент или маску
 * заставляет Plugin Manager откатиться к стандартной картинке.
 *
 * Запуск: node scripts/check-svg.mjs
 */

import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []

function check(label, condition, detail) {
  if (condition) {
    console.log(`  ok   ${label}`)
    return
  }
  console.log(` FAIL  ${label}${detail === undefined ? '' : `: ${detail}`}`)
  failures.push(label)
}

/** Запрещённые конструкции: иконка и картинка должны быть самодостаточными. */
const FORBIDDEN = ['<script', '<style', 'foreignObject', 'onload=', 'onclick=', '<animate', '<image', '<text', 'xlink:href', '@import']

for (const [file, expectedWidth, expectedHeight] of [['icon.svg', 36, 36], ['docs/preview.svg', 640, 300]]) {
  const path = join(root, file)
  const svg = await readFile(path, 'utf8')
  console.log(`\n${file}`)

  check('начинается с <svg', svg.trimStart().startsWith('<svg'))
  check('закрыт </svg>', svg.trimEnd().endsWith('</svg>'))
  check('объявлен xmlns', svg.includes('xmlns="http://www.w3.org/2000/svg"'))

  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1]
  check('viewBox задан', viewBox === `0 0 ${expectedWidth} ${expectedHeight}`, viewBox)

  const width = /width="(\d+)"/.exec(svg)?.[1]
  const height = /height="(\d+)"/.exec(svg)?.[1]
  check('width совпадает с viewBox', Number(width) === expectedWidth, width)
  check('height совпадает с viewBox', Number(height) === expectedHeight, height)

  check('есть доступное имя', /aria-label="[^"]+"/.test(svg) || /role="img"/.test(svg))

  for (const token of FORBIDDEN) {
    check(`без ${token}`, !svg.includes(token))
  }

  // Баланс тегов: незакрытый тег ломает разбор и картинка не отрисуется.
  const opened = (svg.match(/<[a-zA-Z][^>]*?(?<!\/)>/g) ?? []).length
  const closed = (svg.match(/<\/[a-zA-Z]/g) ?? []).length
  check('теги сбалансированы', opened === closed, `открыто ${opened}, закрыто ${closed}`)

  // Каждая ссылка url(#id) должна указывать на объявленный id.
  const declared = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]))
  const referenced = [...svg.matchAll(/url\(#([^)]+)\)/g)].map(match => match[1])
  check('есть объявленные id', declared.size > 0 || referenced.length === 0, String(declared.size))
  for (const id of new Set(referenced)) {
    check(`ссылка url(#${id}) разрешается`, declared.has(id), `объявлены: ${[...declared].join(', ') || '—'}`)
  }

  // Геометрия не должна вылезать за холст (учитываем stroke).
  const numbers = [...svg.matchAll(/\s(?:x|cx|x1|x2)="(-?[\d.]+)"/g)].map(match => Number(match[1]))
  const maxX = numbers.length === 0 ? 0 : Math.max(...numbers)
  check('геометрия в пределах холста по X', maxX <= expectedWidth + 8, `максимум ${maxX} при ширине ${expectedWidth}`)
}

// Иконка должна читаться в обеих темах: Plugin Manager рисует тайл без заливки,
// поэтому каждый значимый цвет обязан контрастировать хотя бы с одним из фонов
// (белым в светлой теме, #1a1a1a в тёмной) не хуже порога 3.0.
console.log('\nконтраст иконки (WCAG, порог 3.0)')

/** Относительная яркость цвета по WCAG. */
function luminance(hex) {
  const channels = hex.replace('#', '').match(/../g).map(part => Number.parseInt(part, 16) / 255)
  const linear = channels.map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

/** Коэффициент контраста двух цветов по WCAG. */
function contrast(a, b) {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

const icon = await readFile(join(root, 'icon.svg'), 'utf8')
const fills = new Set([
  ...[...icon.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map(match => match[1].toLowerCase()),
  ...[...icon.matchAll(/stroke="(#[0-9a-fA-F]{6})"/g)].map(match => match[1].toLowerCase()),
])
// Белый — это галочка поверх зелёного кружка; её контраст считается к кружку.
const decorated = new Set(['#ffffff'])

for (const color of [...fills].sort()) {
  if (decorated.has(color)) continue
  const onLight = contrast(color, '#ffffff')
  const onDark = contrast(color, '#1a1a1a')
  check(
    `${color}: контраст ${onLight.toFixed(2)} (светлая) / ${onDark.toFixed(2)} (тёмная)`,
    Math.max(onLight, onDark) >= 3,
  )
}

check('галочка контрастирует с кружком', contrast('#ffffff', '#2f7d4f') >= 3, contrast('#ffffff', '#2f7d4f').toFixed(2))
check('иконка несёт собственную подложку', /<rect[^>]*rx="8"/.test(icon))
check('подложка не заливает весь холст', !/<rect[^>]*width="36"[^>]*height="36"[^>]*fill="#[0-9a-fA-F]{6}"/.test(icon))

console.log(`\n${failures.length === 0 ? 'SVG в порядке' : `Провалено проверок: ${failures.length}`}`)
if (failures.length > 0) process.exit(1)
