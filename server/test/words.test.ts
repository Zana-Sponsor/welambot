import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { answerIs, CANCEL_WORDS, firstWord, fold, hasWord, iraqiMobile, langOf, NONE_WORDS, phoneIntl, phoneShown, prepare, presetWords, PRESET_WORDS, quantityOf, YES_WORDS } from '../src/words.ts'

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
    assert.equal(firstWord(prepare('دەمەوێت 😍'), presetWords('order')), 'دەمەوێت')
    assert.equal(firstWord(prepare('اريد واحد'), presetWords('order')), 'اريد')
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

  test('every preset list has words in Kurdish, Arabic and English, none empty or repeated', () => {
    for (const [key, lists] of Object.entries(PRESET_WORDS)) {
      for (const lang of ['ckb', 'ar', 'en'] as const) assert.ok(lists[lang].length > 0, `${key}.${lang}`)
      const all = presetWords(key as keyof typeof PRESET_WORDS).map(fold)
      assert.ok(all.every(Boolean), key)
      assert.equal(new Set(all).size, all.length, `${key} has a word twice once folded`)
    }
  })

  test('answers: yes, cancel and none, in each language', () => {
    for (const yes of ['بەڵێ', 'ڕاستە', 'بەلێ ڕاستە', 'نعم', 'تمام', 'Yes', 'ok 👍']) assert.ok(answerIs(yes, YES_WORDS), yes)
    for (const cancel of ['هەڵوەشاندنەوە', 'الغاء', 'إلغاء', 'نامەوێت', 'cancel']) assert.ok(answerIs(cancel, CANCEL_WORDS), cancel)
    for (const none of ['نەخێر', 'نا', 'لا', 'ماكو', 'no']) assert.ok(answerIs(none, NONE_WORDS), none)
    assert.ok(!answerIs('گەڕەکی ئازادی', YES_WORDS))
    assert.ok(!answerIs('سەوز', NONE_WORDS))
  })
})

describe('words: Iraqi mobile numbers and quantities', () => {
  test('a mobile number in any of the ways people write it', () => {
    for (const typed of ['07501234567', '0750 123 4567', '0750-123-4567', '+964 750 123 4567', '009647501234567', '9647501234567', '7501234567', '٠٧٥٠١٢٣٤٥٦٧', '۰۷۵۰۱۲۳۴۵۶۷', 'ژمارەکەم 07501234567']) {
      assert.equal(iraqiMobile(typed), '07501234567', typed)
    }
    assert.equal(iraqiMobile('07701234567'), '07701234567')
    assert.equal(iraqiMobile('07801234567'), '07801234567')
    assert.equal(iraqiMobile('07901234567'), '07901234567')
  })

  test('not a mobile number: too short or long, not Iraqi, a landline, or no digits', () => {
    for (const typed of ['0750123456', '075012345678', '+46701234567', '0661234567', '06601234567', '07201234567', '', 'نازانم', '١٢٣']) {
      assert.equal(iraqiMobile(typed), null, typed)
    }
  })

  test('shown and dialled', () => {
    assert.equal(phoneShown('07501234567'), '0750 123 4567')
    assert.equal(phoneIntl('07501234567'), '+9647501234567')
  })

  test('how many: a number from 1 to 99, in digits or words', () => {
    assert.equal(quantityOf('2'), 2)
    assert.equal(quantityOf('٣ دانە'), 3)
    assert.equal(quantityOf('دوو'), 2)
    assert.equal(quantityOf('ثلاثة'), 3)
    assert.equal(quantityOf('سێ دانەم دەوێت'), 3)
    for (const typed of ['0', '100', 'زۆر', '']) assert.equal(quantityOf(typed), null, typed)
  })
})
