import type { ChoiceField, ChoiceList, OrderField, OrderForm } from './demo'

/*
 * The order form's questions, as Orders shows a buyer's answers, and the lists of answers a form offers (the
 * server has the same lists: server/src/types.ts and answers.ts). The form itself is no longer set up in the app;
 * a template that has one keeps it.
 */

/** The questions after the phone, the city and the address, in the order Messenger asks them. */
export const ORDER_FIELDS: readonly OrderField[] = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'quantity', 'date', 'message', 'notes']
const CHOICE_FIELDS: readonly ChoiceField[] = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'date']
const CHOICE_LISTS: Readonly<Record<ChoiceField, ChoiceList>> = { model: 'models', size: 'sizes', age: 'ages', color: 'colors', flavor: 'flavors', weight: 'weights', date: 'dates' }
const LISTS: readonly ChoiceList[] = CHOICE_FIELDS.map((field) => CHOICE_LISTS[field])

/** Every list of a form (one from an older app or server may lack some). */
export function withLists<T extends Partial<Pick<OrderForm, ChoiceList>>>(form: T): T & Record<ChoiceList, string[]> {
  return { ...form, ...Object.fromEntries(LISTS.map((list) => [list, Array.isArray(form[list]) ? form[list] : []])) } as T & Record<ChoiceList, string[]>
}
