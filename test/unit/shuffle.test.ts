import { expect } from 'chai'
import { describe, it } from 'mocha'

import { shuffle } from '../../src/util/shuffle'

describe('shuffle', function () {
  it('returns every element once and leaves its input as it was', function () {
    const input = ['a', 'b', 'c', 'd', 'e']

    // One shuffle can match the input by chance, but not 50 in a row:
    const orders = new Set<string>()
    for (let i = 0; i < 50; ++i) {
      const output = shuffle(input)
      expect(output).not.equals(input)
      expect(output).to.have.members(['a', 'b', 'c', 'd', 'e'])
      expect(output).to.have.lengthOf(5)
      orders.add(output.join())
    }

    expect(input).deep.equals(['a', 'b', 'c', 'd', 'e'])
    expect(orders.size).greaterThan(1)
  })

  it('handles short arrays', function () {
    expect(shuffle([])).deep.equals([])
    expect(shuffle(['a'])).deep.equals(['a'])
  })
})
