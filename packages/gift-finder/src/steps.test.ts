import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  BUDGET_BANDS,
  STEP_DEFINITIONS,
  STEP_ORDER,
  STEPS,
  assertValidAnswers,
  budgetBand,
  canBuildShortlist,
  isValidAnswer,
  nextStep,
  progress,
} from './steps.ts'
import { GiftFinderInputError } from './types.ts'

describe('the four questions, in §13.2’s order', () => {
  it('asks occasion → recipient → budget → mood', () => {
    assert.deepEqual([...STEP_ORDER], ['occasion', 'recipient', 'budget', 'mood'])
  })

  it('makes exactly one step optional, and it is the last one', () => {
    const optional = STEP_DEFINITIONS.filter((definition) => definition.skippable)
    assert.equal(optional.length, 1)
    assert.equal(optional[0]?.step, STEPS.MOOD)
  })

  it('gives every step at least two options — a question with one answer is not a question', () => {
    for (const definition of STEP_DEFINITIONS) {
      assert.ok(definition.options.length >= 2, `${definition.step} has too few options`)
    }
  })

  it('offers no duplicate option values within a step', () => {
    for (const definition of STEP_DEFINITIONS) {
      const values = definition.options.map((option) => option.value)
      assert.equal(new Set(values).size, values.length, `${definition.step} repeats an option`)
    }
  })
})

describe('nextStep and canBuildShortlist — optional is not the same as last', () => {
  it('asks the first unanswered question', () => {
    assert.equal(nextStep({}), 'occasion')
    assert.equal(nextStep({ occasion: 'birthday' }), 'recipient')
  })

  it('offers the optional question after the required ones', () => {
    assert.equal(
      nextStep({ occasion: 'birthday', recipient: 'sibling', budget: 'under-1000' }),
      'mood',
    )
  })

  it('builds the shortlist without waiting for the optional answer', () => {
    assert.equal(
      canBuildShortlist({ occasion: 'birthday', recipient: 'sibling', budget: 'under-1000' }),
      true,
    )
  })

  it('will not build without a required answer', () => {
    assert.equal(canBuildShortlist({ occasion: 'birthday', recipient: 'sibling' }), false)
  })

  it('returns null once every question has an answer', () => {
    assert.equal(
      nextStep({ occasion: 'birthday', recipient: 'sibling', budget: 'open', mood: 'warm' }),
      null,
    )
  })
})

describe('progress — the bar counts required steps only', () => {
  it('reads 3/3 when the shortlist can be built', () => {
    assert.deepEqual(
      progress({ occasion: 'birthday', recipient: 'sibling', budget: 'under-1000' }),
      { answered: 3, required: 3 },
    )
  })

  it('does not count the optional answer as a fourth requirement', () => {
    assert.deepEqual(
      progress({ occasion: 'birthday', recipient: 'sibling', budget: 'under-1000', mood: 'warm' }),
      { answered: 3, required: 3 },
    )
  })
})

describe('assertValidAnswers — refuse, never ignore', () => {
  it('accepts a valid partial brief', () => {
    assert.doesNotThrow(() => assertValidAnswers({ occasion: 'diwali' }))
  })

  it('refuses an answer the step does not offer', () => {
    assert.throws(
      () => assertValidAnswers({ occasion: 'graduation' }),
      (error: unknown) =>
        error instanceof GiftFinderInputError && /is not an option/.test(error.message),
    )
  })

  it('refuses a step that does not exist', () => {
    assert.throws(() => assertValidAnswers({ colour: 'red' }), GiftFinderInputError)
  })

  it('ignores an absent answer rather than treating it as invalid', () => {
    assert.doesNotThrow(() => assertValidAnswers({ occasion: 'diwali', mood: undefined }))
  })
})

describe('budget bands', () => {
  it('has an open-ended band, because "no limit" is a real answer', () => {
    assert.equal(budgetBand('open').max_minor, null)
  })

  it('increases monotonically, so "one band wider" means something', () => {
    const ceilings = BUDGET_BANDS.map((band) => band.max_minor)
    for (let index = 1; index < ceilings.length; index += 1) {
      const previous = ceilings[index - 1]
      const current = ceilings[index]
      assert.ok(previous !== undefined && previous !== null)
      assert.ok(current !== undefined)
      assert.ok(current === null || current > previous)
    }
  })

  it('refuses an unknown band by name', () => {
    assert.throws(() => budgetBand('under-100'), GiftFinderInputError)
  })

  it('agrees with its own option list', () => {
    for (const band of BUDGET_BANDS) {
      assert.equal(isValidAnswer(STEPS.BUDGET, band.value), true)
    }
  })
})
