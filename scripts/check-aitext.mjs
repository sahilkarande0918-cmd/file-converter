// node scripts/check-aitext.mjs — self-check for the AI-detector text logic.
import assert from 'node:assert/strict'
import { sentences, segment, stylometry, tellsIn, wordDiff, lostFacts, similarity, isProtected } from '../src/lib/aitext.js'

assert.deepEqual(sentences('Dr. Smith arrived at 5 p.m. today. He left! Did he? Yes.'), ['Dr. Smith arrived at 5 p.m. today.', 'He left!', 'Did he?', 'Yes.'])
assert.deepEqual(sentences('Version 2.5 shipped. Great.'), ['Version 2.5 shipped.', 'Great.'])

const ai = 'In today\'s fast-paced world, technology plays a crucial role in shaping society. Furthermore, it is important to note that innovation fosters growth. Moreover, organizations must leverage robust solutions to navigate the ever-evolving landscape. In conclusion, embracing change is paramount for success.'
const human = 'I missed the bus again. Third time this week, and the driver saw me — I swear he did. So I walked. Took forty minutes, my shoes got soaked, and by the time I got to work Dave had already eaten the last donut. Typical Tuesday, honestly.'
const sa = stylometry(ai), sh = stylometry(human)
assert.ok(sa.style > sh.style + 25, `style AI ${sa.style} vs human ${sh.style}`)
assert.ok(sa.aiPhrases >= 8)
assert.ok(sh.burstiness > sa.burstiness)
assert.ok(tellsIn('Furthermore, we delve into the tapestry of ideas.').includes('starts with a stock transition'))

const paras = [{ text: 'Intro', heading: true }, { text: 'a '.repeat(12) }, { text: 'b '.repeat(20) }, { text: 'c '.repeat(700) }]
const segs = segment(paras)
assert.deepEqual(segs[0].paras, [1, 2]) // short paragraphs merged
assert.ok(segs.slice(1).every((s) => s.paras[0] === 3) && segs.length >= 3) // long one split
assert.ok(isProtected({ text: 'Chapter 1', heading: true }) && !isProtected({ text: 'This sentence has well over eight words in it for sure.' }))

assert.deepEqual(wordDiff('the cat sat', 'the dog sat'), [['=', 'the '], ['-', 'cat'], ['+', 'dog'], ['=', ' sat']])
assert.deepEqual(lostFacts('Sales rose 42% in 2023 [3].', 'Sales rose sharply in 2023 [3].'), ['42%'])

const base = 'The quick brown fox jumps over the lazy dog while the farmer watches from the old wooden porch at dawn every single day.'
const sim = similarity(base, `Something else entirely. ${base} And more text here.`)
assert.ok(sim.coverageA > 0.9 && sim.passages.length === 1)
assert.ok(similarity(base, ai).jaccard === 0)
assert.deepEqual(lostFacts('Adoption rose 27% in 2024.', 'Adoption rose 27 percent in 2024.'), [])
assert.deepEqual(lostFacts('Adoption rose 27% in 2024.', 'Adoption rose 27 % last year.'), ['2024'])
console.log('ok aitext', { aiStyle: sa.style, humanStyle: sh.style })
import { styleMatch } from '../src/lib/aitext.js'
const human2 = 'Got home late. The cat had knocked over the plant again, dirt everywhere, and I just stood there for a second. Then I laughed, because what else do you do? Cleaned it up, made tea, went to bed.'
assert.ok(styleMatch(human, human2) > styleMatch(ai, human2), `match human ${styleMatch(human, human2)} vs ai ${styleMatch(ai, human2)}`)
assert.equal(styleMatch(human, human), 100)
console.log('ok styleMatch', styleMatch(human, human2), styleMatch(ai, human2))
// a 30+ word paragraph is scored on its own, so editing it shows its own score
assert.equal(segment([{ text: 'x '.repeat(47) }, { text: 'y '.repeat(80) }]).length, 2)
console.log('ok segment granularity')
import { joinLines } from '../src/lib/aitext.js'
const lines = ['CHAPTER 1: INTRODUCTION', 'Beam deflection governs the stiffness of structural members, yet in teaching laboratories it', 'is still often read manually from a dial gauge. This project develops a low-cost, Arduino-', 'based system that records the load.', '1.2 Problem Statement', '- first bullet item here', '- second bullet item']
const joined = joinLines(lines.map((text) => ({ text, heading: false })))
assert.equal(joined.length, 5)
assert.ok(joined[0].heading && joined[2].heading)
assert.equal(joined[1].text, 'Beam deflection governs the stiffness of structural members, yet in teaching laboratories it is still often read manually from a dial gauge. This project develops a low-cost, Arduino-based system that records the load.')
assert.deepEqual(joined[1].parts, [1, 2, 3])
console.log('ok joinLines')
import { isProse } from '../src/lib/aitext.js'
assert.equal(isProse('Abstract iv Acknowledgement v 1 Introduction 1 1.1 Background . . . . . . . . . . . . . . 1 1.2 Motivation . . . . . . 3'), false)
assert.equal(isProse('SiteFlow Create and assign drawing View reports and agenda Project Manager Authorise new revision Architect Approve Drawing Contractor Execute Site'), false)
assert.equal(isProse('1 2 3 4 5 10.5 20.1 30 40 50 60 70 80 90 100 Total 550'), false)
assert.equal(isProse('Anyone who has spent time on a building site knows the question of where that drawing is. Most of the delay comes from waiting.'), true)
console.log('ok isProse')
