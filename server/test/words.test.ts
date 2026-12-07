import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { firstWord, fold, hasWord, langOf, prepare, presetWords, PRESET_WORDS } from '../src/words.ts'

const has = (comment: string, word: string) => hasWord(prepare(comment), word)

describe('words: Kurdish and Arabic as people type them', () => {
  test('folding: one letter for each sound, whatever the keyboard; no diacritics, tatweel, marks or repeats', () => {
    // Kurdish keyboard and Arabic keyboard, the same word.
    assert.equal(fold('نرخی چەندە'), fold('نرخي چهنده'))
    assert.equal(fold('کوێ'), fold('كوي'))
    assert.equal(fold('ڕەنگ'), fold('رەنگ'))
    assert.equal(fold('ئۆردەر'), fold('اوردەر'))
    assert.equal(fold('سَعـــر'), 'سعر')
    assert.equal(fold('سعرررر؟؟'), 'سعر')
    assert.equal(fold('PRICE!!'), 'price')
    assert.equal(fold('٠٧٥٠ ۱۲۳'), '0750 123')
    assert.equal(fold('  نرخ 😍👍  ،  تکایە  '), 'نرخ تکایه')
    // Direction marks and joiners some keyboards add.
    assert.equal(fold('نر\u200cخ\u200f'), 'نرخ')
  })

  test('a word matches a whole word, its start (Kurdish endings), a phrase, and Arabic words with their article', () => {
    assert.ok(has('نرخ؟', 'نرخ'))
    assert.ok(has('نرخەکەی چەندە کاکە', 'نرخ'))
    assert.ok(has('ناونیشانتان لە کوێیە؟', 'ناونیشان'))
    assert.ok(has('ئەمە بە چەندە', 'بە چەند'))
    assert.ok(has('شكد السعر', 'سعر'))
    assert.ok(has('Price please', 'price'))
    assert.ok(has('how much is it', 'how much'))
    assert.ok(has('سعررررر', 'سعر'))
    // Typed with the other keyboard.
    assert.ok(has('نرخي چهنده', 'نرخی چەندە'))
    // Not inside another word, and short words only whole.
    assert.ok(!has('نەرخ', 'نرخ'))
    assert.ok(!has('نامەوێت', 'نا'))
    assert.ok(has('نا سوپاس', 'نا'))
    assert.ok(!has('', 'نرخ'))
    assert.ok(!has('نرخ', ''))
  })

  test('the first word found, as the list writes it', () => {
    assert.equal(firstWord(prepare('بكم هذا؟'), presetWords('price')), 'بكم')
    assert.equal(firstWord(prepare('زۆر جوانە'), presetWords('price')), null)
    assert.equal(firstWord(prepare('گەیاندن هەیە؟'), presetWords('delivery')), 'گەیاندن')
    assert.equal(firstWord(prepare('وين محلكم'), presetWords('address')), 'وين')
  })

  test('the language to answer in: the matched word’s, else the letters, Kurdish when they say nothing', () => {
    assert.equal(langOf('شكد السعر', 'شكد'), 'ar')
    assert.equal(langOf('سعر', 'سعر'), 'ar')
    assert.equal(langOf('نرخ', 'نرخ'), 'ckb')
    assert.equal(langOf('ئەمە زۆر جوانە'), 'ckb')
    assert.equal(langOf('هذه القطعة جميلة جدا'), 'ar')
    // Arabic's own yeh (ي) is a hint of an Arabic keyboard; plain letters say nothing.
    assert.equal(langOf('جميل'), 'ar')
    assert.equal(langOf('سلام'), 'ckb')
    assert.equal(langOf('nice!'), 'ckb')
    // A word the owner added: the letters decide.
    assert.equal(langOf('الطلبية متوفرة؟', 'متوفرة'), 'ar')
  })

  test('every preset list has words in Kurdish, Arabic and English, none empty or repeated; the questions’ kinds only', () => {
    assert.deepEqual(Object.keys(PRESET_WORDS), ['price', 'address', 'delivery', 'phone', 'hours', 'size'])
    for (const [key, lists] of Object.entries(PRESET_WORDS)) {
      for (const lang of ['ckb', 'ar', 'en'] as const) assert.ok(lists[lang].length > 0, `${key}.${lang}`)
      const all = presetWords(key as keyof typeof PRESET_WORDS).map(fold)
      assert.ok(all.every(Boolean), key)
      assert.equal(new Set(all).size, all.length, `${key} has a word twice once folded`)
    }
  })
})
