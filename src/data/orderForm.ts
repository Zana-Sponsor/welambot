import type { ChoiceField, ChoiceList, OrderCategory, OrderField, OrderForm } from './demo'

/*
 * The order form's kinds of shop and questions, as the template editor offers them and Orders shows the
 * answers (the server has the same lists: server/src/types.ts and answers.ts). Part of the downloads of those
 * two screens.
 */

/** Each kind of shop with its mark, in the order the editor lists them (the most common first). */
export const CATEGORIES: readonly { value: OrderCategory; mark: string }[] = [
  { value: 'clothing', mark: '👗' },
  { value: 'shoes', mark: '👟' },
  { value: 'kids', mark: '🧸' },
  { value: 'bags', mark: '👜' },
  { value: 'accessories', mark: '⌚' },
  { value: 'jewelry', mark: '💍' },
  { value: 'perfume', mark: '🌸' },
  { value: 'beauty', mark: '💄' },
  { value: 'cleaning', mark: '🧴' },
  { value: 'food', mark: '🍯' },
  { value: 'sweets', mark: '🎂' },
  { value: 'meals', mark: '🍔' },
  { value: 'electronics', mark: '💻' },
  { value: 'phones', mark: '📱' },
  { value: 'home', mark: '🏠' },
  { value: 'furniture', mark: '🛋️' },
  { value: 'books', mark: '📚' },
  { value: 'health', mark: '💊' },
  { value: 'sports', mark: '⚽' },
  { value: 'car', mark: '🚗' },
  { value: 'flowers', mark: '💐' },
  { value: 'pets', mark: '🐾' },
  { value: 'other', mark: '📦' },
]

export const markOf = (category: OrderCategory) => CATEGORIES.find((entry) => entry.value === category)?.mark ?? '📦'

/** The questions after the phone, the city and the address, in the order Messenger asks them. */
export const ORDER_FIELDS: readonly OrderField[] = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'quantity', 'date', 'message', 'notes']
export const CHOICE_FIELDS: readonly ChoiceField[] = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'date']
export const CHOICE_LISTS: Readonly<Record<ChoiceField, ChoiceList>> = { model: 'models', size: 'sizes', age: 'ages', color: 'colors', flavor: 'flavors', weight: 'weights', date: 'dates' }
export const LISTS: readonly ChoiceList[] = CHOICE_FIELDS.map((field) => CHOICE_LISTS[field])
export const isChoice = (field: OrderField): field is ChoiceField => (CHOICE_FIELDS as readonly string[]).includes(field)

/** Each kind of shop's questions, before the owner changes them (the server's are the same). */
export const CATEGORY_FIELDS: Readonly<Record<OrderCategory, readonly OrderField[]>> = {
  clothing: ['size', 'color', 'quantity', 'notes'],
  shoes: ['size', 'color', 'quantity', 'notes'],
  kids: ['age', 'color', 'quantity', 'notes'],
  bags: ['color', 'quantity', 'notes'],
  accessories: ['color', 'quantity', 'notes'],
  jewelry: ['size', 'quantity', 'notes'],
  perfume: ['size', 'quantity', 'notes'],
  beauty: ['color', 'quantity', 'notes'],
  cleaning: ['quantity', 'notes'],
  food: ['weight', 'quantity', 'notes'],
  sweets: ['flavor', 'weight', 'date', 'message', 'notes'],
  meals: ['quantity', 'notes'],
  electronics: ['model', 'color', 'quantity', 'notes'],
  phones: ['model', 'color', 'quantity', 'notes'],
  home: ['color', 'quantity', 'notes'],
  furniture: ['size', 'color', 'quantity', 'notes'],
  books: ['quantity', 'notes'],
  health: ['quantity', 'notes'],
  sports: ['size', 'color', 'quantity', 'notes'],
  car: ['model', 'quantity', 'notes'],
  flowers: ['date', 'message', 'notes'],
  pets: ['quantity', 'notes'],
  other: ['quantity', 'notes'],
}

/** Sizes that read the same in every language (a kind's other ready answers are in the owner's: i18n/shop.ts). */
export const CATEGORY_SIZES: Partial<Readonly<Record<OrderCategory, readonly string[]>>> = {
  clothing: ['S', 'M', 'L', 'XL', 'XXL'],
  shoes: ['37', '38', '39', '40', '41', '42', '43', '44'],
  sports: ['S', 'M', 'L', 'XL', 'XXL'],
  perfume: ['30ml', '50ml', '100ml'],
}

/** A kind's ready answers for each question, in the owner's language. */
export function readyChoices(category: OrderCategory, defaults: Partial<Record<OrderCategory, Partial<Record<ChoiceList, string[]>>>>): Record<ChoiceList, string[]> {
  const own = defaults[category] ?? {}
  return Object.fromEntries(LISTS.map((list) => [list, [...(list === 'sizes' ? (CATEGORY_SIZES[category] ?? own.sizes ?? []) : (own[list] ?? []))]])) as Record<ChoiceList, string[]>
}

/** Every list of a form (one from an older app or server may lack some). */
export function withLists<T extends Partial<Pick<OrderForm, ChoiceList>>>(form: T): T & Record<ChoiceList, string[]> {
  return { ...form, ...Object.fromEntries(LISTS.map((list) => [list, Array.isArray(form[list]) ? form[list] : []])) } as T & Record<ChoiceList, string[]>
}
