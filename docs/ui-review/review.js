// Classic scripts keep the entire review usable from file:// without a server.
const inventory = window.screenInventory
const $ = selector => document.querySelector(selector)
const labels = { before: 'Before', after: 'After · Dark', light: 'After · Light', compact: 'After · Compact' }
const concepts = [
  { id: 'atlas', name: 'Atlas', designer: 'Astra', rank: [1, 1], use: 'Selected base', tag: 'base',
    note: 'Paired a pine explorer with a clear active path. Its navigation and stacked mark anchor both themes.' },
  { id: 'orbit', name: 'Orbit', designer: 'Astra', rank: [2, 3], use: 'Adopted in part', tag: 'part',
    note: 'Charcoal surfaces, segmented controls and selection cues carried over. Its overlay crowded Run.' },
  { id: 'slate', name: 'Slate', designer: 'Astra', rank: [3, 6], use: 'Adopted in part', tag: 'part',
    note: 'Connection rows and schema bars survived. The extra navigation bar took room from the workspace.' },
  { id: 'opal', name: 'Opal', designer: 'Claude Opus', rank: [4, 4], use: 'Adopted in part', tag: 'part',
    note: 'Full-height comparisons made changes easy to scan. The warm ledger styling stayed in the concept.' },
  { id: 'carbon', name: 'Carbon', designer: 'Claude Opus', rank: [5, 2], use: 'Adopted in part', tag: 'part',
    note: 'Compact paging and shortcut hints freed up space. Amber remains reserved for warnings.' },
  { id: 'willow', name: 'Willow', designer: 'Astra', rank: [6, 7], use: 'Discarded',
    note: 'A violet activity rail gave the app character but competed with long database and collection names.' },
  { id: 'clay', name: 'Clay', designer: 'Claude Opus', rank: [7, 5], use: 'Discarded',
    note: 'The always-visible inspector helped with one record and left too little room for the rest of the grid.' },
]
const approach = {
  Workspace: 'Atlas supplied the explorer and welcome mark. Orbit informed the dark palette and warnings. The app keeps its native title area clear.',
  Connections: 'Slate gave the directory its rows. Atlas supplied the sheet hierarchy. The actual forms keep the available driver and credential options.',
  Queries: 'Atlas organizes the workspace, Orbit guides selection and Carbon keeps paging compact. Values retain their original BSON meaning.',
  Documents: 'Atlas keeps editing in a tab. Opal gives the comparison room for two aligned sources. Narrow windows also support stacked views.',
  Structure: 'Atlas keeps inspection close to the collection. Slate pairs visual field coverage with actual percentages.',
  Transfers: 'Atlas keeps source, target and outcomes together. The running app adapts each step to the real file format and tools.',
  Preferences: 'Atlas provides a common settings frame. Orbit inspired the previews and the contrast between selected and available options.',
}

for (const item of concepts) {
  labels[item.id] = item.name + ' · ' + item.designer
  $('#reference optgroup').append(new Option(item.name, item.id))
  const tr = document.createElement('tr')
  for (const value of [labels[item.id], ...item.rank, item.use]) {
    const td = document.createElement('td')
    td.textContent = value
    tr.append(td)
  }
  $('tbody').append(tr)
}

const groups = [...new Set(inventory.map(s => s.group))]
const zoom = $('#zoom')
const decision = $('#decision')
const menu = $('#sidebar')
const fields = $('#filter')
let current = inventory.find(s => s.id === location.hash.slice(1)) || inventory.find(s => s.id === 'table')
let filtered = inventory
let mode = 'pair'
let variant = 'after'
let enlarged = 'after'

function toggleMenu(open) {
  menu.classList.toggle('open', open)
  $('#open').setAttribute('aria-expanded', String(open))
  if (open) fields.focus()
}

function screenLink(offset) {
  const selected = filtered.length > 1 && filtered.includes(current) ? filtered : inventory
  return selected[(selected.indexOf(current) + offset + selected.length) % selected.length]
}

function navigation() {
  const phrase = fields.value.trim().toLowerCase()
  filtered = inventory.filter(s => [s.title, s.group, s.id, s.source].join(' ').toLowerCase().includes(phrase))
  const nav = $('nav')
  nav.replaceChildren()
  if (!filtered.length) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = 'No matching screens. Press Escape to clear the search.'
    nav.append(empty)
  }
  for (const group of groups) {
    const matches = filtered.filter(screen => screen.group === group)
    if (!matches.length) continue
    const section = document.createElement('details')
    section.open = !!phrase || group === current.group
    const heading = document.createElement('summary')
    heading.textContent = group
    const count = document.createElement('span')
    count.textContent = matches.length
    heading.append(count)
    section.append(heading)
    for (const screen of matches) {
      const link = document.createElement('a')
      link.href = '#' + screen.id
      const number = document.createElement('span')
      number.className = 'ordinal'
      number.textContent = String(inventory.indexOf(screen) + 1).padStart(2, '0')
      link.append(number, screen.title)
      if (screen === current) link.setAttribute('aria-current', 'page')
      link.onclick = () => toggleMenu(false)
      section.append(link)
    }
    nav.append(section)
  }
  $('.count').textContent = phrase ? filtered.length + ' of ' + inventory.length + ' screens' :
    inventory.length + ' screens · ' + concepts.length * inventory.length + ' mocks'
  if (!phrase) $('nav [aria-current]')?.scrollIntoView({ block: 'nearest' })
  $('#continue').href = '#' + screenLink(1).id
  $('#continue').textContent = 'Next · ' + screenLink(1).title + ' →'
}

function imagePath(key) {
  const path = 'assets/' + key + '/' + current.id + '.webp'
  return window.reviewImages?.[path] || path
}

function shot(key) {
  const img = document.createElement('img')
  img.src = imagePath(key)
  img.className = key
  img.alt = current.title + ' — ' + labels[key]
  return img
}

function frame(key, proposal) {
  const result = document.createElement('button')
  result.className = 'frame'
  result.title = 'Enlarge ' + labels[key] + ' — ' + current.title
  result.onclick = () => showImage(key)
  const title = document.createElement('span')
  title.className = 'image-title'
  const image = document.createElement('span')
  image.className = 'image'
  image.append(shot(key))
  if (proposal) {
    title.textContent = proposal.name
    const tag = document.createElement('span')
    tag.className = 'tag ' + (proposal.tag || '')
    tag.textContent = proposal.use
    title.append(tag)
    const detail = document.createElement('span')
    detail.className = 'detail'
    detail.textContent = proposal.designer + ' · ' + proposal.note
    result.append(image, title, detail)
  } else {
    const mock = concepts.find(item => item.id === key)
    title.textContent = mock ? mock.name : key === 'before' ? 'Before' : 'After'
    const label = document.createElement('span')
    label.className = 'label'
    label.textContent = mock ? 'Proposal · ' + mock.designer : key === 'before' ? 'Original workspace' : labels[key].split(' · ')[1]
    title.append(label)
    result.append(title, image)
  }
  title.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#expand"/></svg>')
  return result
}

function comparison() {
  const container = $('#comparison')
  const reference = $('#reference').value
  const label = labels[reference].split(' · ')[0]
  $('#reference').disabled = mode === 'solo'
  container.replaceChildren()
  if (variant === 'compact' && mode === 'slider') mode = 'pair'
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
    button.disabled = variant === 'compact' && button.dataset.mode === 'slider'
    button.title = button.disabled ? 'Reveal requires matching window sizes' : ''
  }
  container.className = mode
  if (mode !== 'slider') {
    if (mode === 'pair') container.append(frame(reference))
    container.append(frame(variant))
    return
  }
  const panel = document.createElement('div')
  panel.className = 'frame'
  panel.innerHTML = '<div class="image-title"><span></span><span class="label">Drag to reveal</span><span style="margin-left:auto">After</span></div>'
  panel.querySelector('span').textContent = label
  const reveal = document.createElement('div')
  reveal.className = 'reveal'
  const top = shot(reference)
  top.className = 'top'
  const input = document.createElement('input')
  input.type = 'range'
  input.setAttribute('aria-label', 'Percentage shown for ' + label)
  input.value = 50
  const grip = document.createElement('span')
  grip.className = 'grip'
  grip.textContent = '↔'
  input.oninput = () => reveal.style.setProperty('--cut', input.value + '%')
  input.oninput()
  reveal.append(shot(variant), top, input, grip)
  panel.append(reveal)
  container.append(panel)
}

function render() {
  document.title = current.title + ' · MongoPal screen review'
  $('#group').textContent = current.group
  $('#position').textContent = String(inventory.indexOf(current) + 1).padStart(2, '0') + ' / ' + inventory.length
  $('h1').textContent = current.title
  $('#note').textContent = current.note
  $('#source').textContent = current.source
  $('#approach').textContent = approach[current.group]
  comparison()
  $('.concepts').replaceChildren(...concepts.map(c => frame(c.id, c)))
  navigation()
}

function showImage(key) {
  enlarged = key
  const image = $('#zoom img')
  $('#zoom-title').textContent = current.title + ' · ' + labels[key]
  image.alt = $('#zoom-title').textContent
  image.classList.remove('full')
  $('#actual').setAttribute('aria-pressed', 'false')
  $('.zoom-body').scrollTo(0, 0)
  image.src = imagePath(key)
  if (!zoom.open) zoom.showModal()
}

function step(offset) {
  if (zoom.open) {
    const keys = Object.keys(labels)
    showImage(keys[(keys.indexOf(enlarged) + offset + keys.length) % keys.length])
  } else location.hash = screenLink(offset).id
}

for (const button of document.querySelectorAll('.prev, .next')) {
  button.onclick = () => step(button.classList.contains('prev') ? -1 : 1)
}
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close()
for (const dialog of [zoom, decision]) {
  dialog.onclick = e => { if (e.target === dialog) dialog.close() }
}
$('#actual').onclick = $('#zoom img').onclick = () => {
  const full = $('#zoom img').classList.toggle('full')
  $('#actual').setAttribute('aria-pressed', String(full))
}
$('#rationale').onclick = () => decision.showModal()
$('#open').onclick = () => toggleMenu(true)
$('#dismiss').onclick = () => toggleMenu(false)
$('main').addEventListener('pointerdown', () => toggleMenu(false))
$('#layout').onclick = e => {
  if (e.target.dataset.mode) { mode = e.target.dataset.mode; comparison() }
}
$('#variant').onchange = e => { variant = e.target.value; comparison() }
$('#reference').onchange = comparison
fields.oninput = navigation
fields.onkeydown = e => {
  if (e.key === 'Enter' && filtered.length) {
    location.hash = filtered[0].id
    toggleMenu(false)
    fields.blur()
  }
}
window.onhashchange = () => {
  current = inventory.find(s => s.id === location.hash.slice(1)) || current
  render()
  window.scrollTo(0, 0)
}
window.onkeydown = e => {
  if (decision.open || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Escape' && !zoom.open) {
    if (fields.value) { fields.value = ''; navigation() }
    else toggleMenu(false)
    return
  }
  if (e.target.matches('input, select')) return
  if (e.key === '/' && !zoom.open) {
    e.preventDefault()
    if (window.matchMedia('(max-width: 880px)').matches) toggleMenu(true)
    fields.focus()
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault()
    step(e.key === 'ArrowRight' ? 1 : -1)
  }
}
render()
