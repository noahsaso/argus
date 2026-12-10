import { FeegrantAllowance } from '@/db'
import { FeegrantAllowanceJson } from '@/types'

/**
 * A granter with many grantees and a grantee with many granters, used to test
 * that feegrant allowance queries stay bounded and page correctly.
 */
export const BIG_GRANTER = 'xion1biggranter'
export const BIG_GRANTEE = 'xion1biggrantee'
export const OTHER_GRANTER = 'xion1othergranter'
// Has exactly 1000 active allowances (the unpaginated maximum), followed by
// revoked ones that sort after them.
export const EXACT_GRANTER = 'xion1exactgranter'

export const BIG_GRANTER_GRANTEES = 2500
export const BIG_GRANTEE_GRANTERS = 1500

const pad = (i: number) => i.toString().padStart(5, '0')
export const granteeAddress = (i: number) => `xion1grantee${pad(i)}`
export const granterAddress = (i: number) => `xion1granter${pad(i)}`

type Row = {
  granter: string
  grantee: string
  blockHeight: number
  active: boolean
  allowanceData: string
}

const buildRows = (): Row[] => {
  const rows: Row[] = []

  for (let i = 0; i < BIG_GRANTER_GRANTEES; i++) {
    const grantee = granteeAddress(i)
    const push = (blockHeight: number, active: boolean, data: string) =>
      rows.push({
        granter: BIG_GRANTER,
        grantee,
        blockHeight,
        active,
        allowanceData: data,
      })

    push(100, true, `g${i}-v1`)
    if (i % 5 === 0) {
      // Revoked at 200. Every other one of these is granted again at 300.
      push(200, false, '')
      if (i % 10 === 0) {
        push(300, true, `g${i}-v3`)
      }
    } else {
      if (i % 7 === 0) {
        // Updated at 250.
        push(250, true, `g${i}-v2`)
      }
      if (i % 11 === 0) {
        // Revoked after the latest indexed block (300), so it must not be
        // seen by queries at the latest block.
        push(350, false, '')
      }
    }

    // A different granter shares some grantees, and must never leak into the
    // big granter's results.
    if (i % 3 === 0) {
      rows.push({
        granter: OTHER_GRANTER,
        grantee,
        blockHeight: 150,
        active: true,
        allowanceData: `other-${i}`,
      })
    }
  }

  for (let i = 0; i < 1005; i++) {
    rows.push({
      granter: EXACT_GRANTER,
      grantee: granteeAddress(i),
      blockHeight: 100,
      active: true,
      allowanceData: `e${i}`,
    })
    if (i >= 1000) {
      rows.push({
        granter: EXACT_GRANTER,
        grantee: granteeAddress(i),
        blockHeight: 200,
        active: false,
        allowanceData: '',
      })
    }
  }

  for (let j = 0; j < BIG_GRANTEE_GRANTERS; j++) {
    const granter = granterAddress(j)
    rows.push({
      granter,
      grantee: BIG_GRANTEE,
      blockHeight: 100,
      active: true,
      allowanceData: `r${j}-v1`,
    })
    if (j % 4 === 0) {
      rows.push({
        granter,
        grantee: BIG_GRANTEE,
        blockHeight: 200,
        active: false,
        allowanceData: '',
      })
    }
  }

  return rows
}

const timeUnixMsForHeight = (height: number) => 1640995200000 + height * 1000

const toJson = (row: Row): FeegrantAllowanceJson => ({
  granter: row.granter,
  grantee: row.grantee,
  allowanceData: row.allowanceData,
  allowanceType: row.active ? 'BasicAllowance' : null,
  active: row.active,
  block: {
    height: row.blockHeight.toString(),
    timeUnixMs: timeUnixMsForHeight(row.blockHeight).toString(),
    timestamp: new Date(timeUnixMsForHeight(row.blockHeight)).toISOString(),
  },
})

/**
 * Insert the fixture and return a function that computes, in plain JS and
 * independently of the SQL under test, the expected active allowances at a
 * block height: the latest event per granter-grantee pair at or below the
 * height, kept only if active, ordered by the counterparty address.
 */
export const createLargeFeegrantFixture = async () => {
  const rows = buildRows()

  for (let i = 0; i < rows.length; i += 1000) {
    await FeegrantAllowance.bulkCreate(
      rows.slice(i, i + 1000).map((row) => ({
        granter: row.granter,
        grantee: row.grantee,
        blockHeight: row.blockHeight.toString(),
        blockTimeUnixMs: timeUnixMsForHeight(row.blockHeight).toString(),
        blockTimestamp: new Date(timeUnixMsForHeight(row.blockHeight)),
        allowanceData: row.allowanceData,
        allowanceType: row.active ? 'BasicAllowance' : null,
        active: row.active,
      }))
    )
  }

  const expected = (
    address: string,
    type: 'granted' | 'received',
    height: number
  ): FeegrantAllowanceJson[] => {
    const latest = new Map<string, Row>()
    for (const row of rows) {
      if (
        (type === 'granted' ? row.granter : row.grantee) !== address ||
        row.blockHeight > height
      ) {
        continue
      }
      const key = `${row.granter}:${row.grantee}`
      const current = latest.get(key)
      if (!current || current.blockHeight < row.blockHeight) {
        latest.set(key, row)
      }
    }

    const counterparty = (row: Row) =>
      type === 'granted' ? row.grantee : row.granter

    return [...latest.values()]
      .filter((row) => row.active)
      .sort((a, b) => (counterparty(a) < counterparty(b) ? -1 : 1))
      .map(toJson)
  }

  return { rowCount: rows.length, expected }
}
