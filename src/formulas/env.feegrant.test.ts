import { QueryTypes } from 'sequelize'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FeegrantAllowance } from '@/db'
import {
  BIG_GRANTEE,
  BIG_GRANTER,
  OTHER_GRANTER,
  createLargeFeegrantFixture,
} from '@/test/feegrant'
import {
  DependableEventModel,
  FEEGRANT_ALLOWANCES_DEFAULT_LIMIT,
  FEEGRANT_ALLOWANCES_MAX_LIMIT,
  FeegrantAllowanceJson,
} from '@/types'

import { getEnv } from './env'

describe('getFeegrantAllowances', () => {
  let expected: Awaited<
    ReturnType<typeof createLargeFeegrantFixture>
  >['expected']

  beforeEach(async () => {
    ;({ expected } = await createLargeFeegrantFixture())
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const makeEnv = (height: number) => {
    const fetched: DependableEventModel[][] = []
    const env = getEnv({
      chainId: 'test',
      block: {
        height: BigInt(height),
        timeUnixMs: BigInt(1640995200000 + height * 1000),
      },
      onFetch: (events) => {
        fetched.push(events)
      },
    })
    return { env, fetched }
  }

  // Walk every page with the given limit, checking that each page is full
  // except the last.
  const walk = async (
    address: string,
    type: 'granted' | 'received',
    height: number,
    limit: number
  ) => {
    const { env } = makeEnv(height)
    const all: FeegrantAllowanceJson[] = []
    let startAfter: string | undefined
    for (let page = 0; ; page++) {
      // Guard against a cursor that never advances.
      expect(page).toBeLessThan(100)

      const result =
        (await env.getFeegrantAllowances(address, type, {
          limit,
          startAfter,
        })) ?? []
      expect(result.length).toBeLessThanOrEqual(limit)
      all.push(...result)

      if (result.length < limit) {
        break
      }
      const last = result[result.length - 1]
      startAfter = type === 'granted' ? last.grantee : last.granter
    }
    return all
  }

  it('never loads more rows than the limit from the database', async () => {
    const { env, fetched } = makeEnv(300)

    const page = await env.getFeegrantAllowances(BIG_GRANTER, 'granted', {
      limit: 100,
    })
    expect(page).toHaveLength(100)
    // Every row built by the query is passed to the hook, so this is the
    // number of rows that left the database.
    expect(fetched).toHaveLength(1)
    expect(fetched[0]).toHaveLength(100)
    expect(page).toEqual(expected(BIG_GRANTER, 'granted', 300).slice(0, 100))
  })

  it('uses the default limit when none is given', async () => {
    const { env, fetched } = makeEnv(300)

    const page = await env.getFeegrantAllowances(BIG_GRANTER)
    expect(page).toHaveLength(FEEGRANT_ALLOWANCES_DEFAULT_LIMIT)
    expect(fetched[0]).toHaveLength(FEEGRANT_ALLOWANCES_DEFAULT_LIMIT)
  })

  type PlanNode = {
    'Node Type': string
    'Actual Rows'?: number
    'Index Name'?: string
    Plans?: PlanNode[]
  }
  const flattenPlan = (node: PlanNode): PlanNode[] => [
    node,
    ...(node.Plans ?? []).flatMap(flattenPlan),
  ]

  // Run EXPLAIN ANALYZE on the getter's query with sequential and bitmap scans
  // disabled, as the fixture table is too small for the planner to prefer an
  // index otherwise. Neither setting can remove a Sort the query shape needs.
  const explainGetterQuery = async (
    address: string,
    type: 'granted' | 'received',
    pagination: { limit: number; startAfter?: string }
  ) => {
    const querySpy = vi.spyOn(FeegrantAllowance.sequelize!, 'query')
    const { env } = makeEnv(300)
    await env.getFeegrantAllowances(address, type, pagination)
    expect(querySpy).toHaveBeenCalledTimes(1)
    const [sql, options] = querySpy.mock.calls[0] as [string, any]
    querySpy.mockRestore()

    const sequelize = FeegrantAllowance.sequelize!
    await sequelize.query('ANALYZE "FeegrantAllowances"')
    const plan = await sequelize.transaction(async (transaction) => {
      await sequelize.query('SET LOCAL enable_seqscan = off', { transaction })
      await sequelize.query('SET LOCAL enable_bitmapscan = off', {
        transaction,
      })
      const [{ 'QUERY PLAN': result }] = (await sequelize.query(
        `EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`,
        { bind: options.bind, type: QueryTypes.SELECT, transaction }
      )) as [{ 'QUERY PLAN': [{ Plan: PlanNode }] }]
      return result[0].Plan
    })

    return { sql, bind: options.bind, nodes: flattenPlan(plan) }
  }

  it('applies LIMIT in SQL on top of the latest-per-pair and active filter', async () => {
    const { sql, bind, nodes } = await explainGetterQuery(
      BIG_GRANTER,
      'granted',
      { limit: 50, startAfter: 'xion1grantee00100' }
    )

    expect(sql).toMatch(/DISTINCT ON \("grantee"\)/)
    expect(sql).toMatch(/WHERE "active" = true/)
    expect(sql).toMatch(/LIMIT \$4/)
    expect(sql).not.toMatch(/SELECT \*/)
    expect(bind).toEqual([BIG_GRANTER, '300', 'xion1grantee00100', '50'])

    // Postgres stops after one page: there is no Sort anywhere in the plan
    // (a Sort above DISTINCT ON would consume every remaining row of the
    // granter before LIMIT), and the index scan reads only about one page of
    // rows instead of the granter's ~2,400 remaining rows.
    expect(nodes[0]['Node Type']).toBe('Limit')
    expect(nodes.map((node) => node['Node Type'])).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/Sort/)])
    )
    const scans = nodes.filter((node) => node['Index Name'])
    expect(scans).toHaveLength(1)
    expect(scans[0]['Actual Rows']).toBeGreaterThanOrEqual(50)
    expect(scans[0]['Actual Rows']).toBeLessThan(150)
  })

  it('orders the received query by granter only', async () => {
    const { sql } = await explainGetterQuery(BIG_GRANTEE, 'received', {
      limit: 50,
    })
    expect(sql).toMatch(/DISTINCT ON \("granter"\)/)
    expect(sql).toMatch(/ORDER BY "granter" ASC\s+LIMIT/)
  })

  it('pages through a large granter with no duplicates or gaps', async () => {
    for (const [height, limit] of [
      [300, 333],
      [300, FEEGRANT_ALLOWANCES_MAX_LIMIT],
      [150, 1],
    ] as const) {
      // A limit of 1 over 2500 grantees would take 2500 queries, so only
      // check the first few pages for it.
      if (limit === 1) {
        const { env } = makeEnv(height)
        const first = await env.getFeegrantAllowances(BIG_GRANTER, 'granted', {
          limit,
        })
        const second = await env.getFeegrantAllowances(BIG_GRANTER, 'granted', {
          limit,
          startAfter: first![0].grantee,
        })
        expect([...first!, ...second!]).toEqual(
          expected(BIG_GRANTER, 'granted', height).slice(0, 2)
        )
        continue
      }

      const all = await walk(BIG_GRANTER, 'granted', height, limit)
      const grantees = all.map(({ grantee }) => grantee)
      expect(new Set(grantees).size).toBe(grantees.length)
      expect(all).toEqual(expected(BIG_GRANTER, 'granted', height))
    }
  })

  it('returns the latest event per grantee and drops revoked ones', async () => {
    const all = await walk(BIG_GRANTER, 'granted', 300, 1000)
    const byGrantee = Object.fromEntries(all.map((a) => [a.grantee, a]))

    // Updated at 250.
    expect(byGrantee['xion1grantee00007'].allowanceData).toBe('g7-v2')
    expect(byGrantee['xion1grantee00007'].block.height).toBe('250')
    // Revoked at 200 and granted again at 300.
    expect(byGrantee['xion1grantee00010'].allowanceData).toBe('g10-v3')
    // Revoked at 200 and never granted again.
    expect(byGrantee['xion1grantee00005']).toBeUndefined()
    // Revoked at 350, after the queried block, so still active at 300.
    expect(byGrantee['xion1grantee00011'].allowanceData).toBe('g11-v1')
    // Only the big granter's allowances.
    expect(all.every(({ granter }) => granter === BIG_GRANTER)).toBe(true)
    expect(all.every(({ active }) => active)).toBe(true)

    // At block 150 nothing has been revoked yet.
    const earlier = await walk(BIG_GRANTER, 'granted', 150, 1000)
    expect(earlier).toHaveLength(2500)
    expect(
      earlier.find(({ grantee }) => grantee === 'xion1grantee00005')
        ?.allowanceData
    ).toBe('g5-v1')

    // A different granter with some of the same grantees.
    expect(await walk(OTHER_GRANTER, 'granted', 300, 1000)).toEqual(
      expected(OTHER_GRANTER, 'granted', 300)
    )
  })

  it('pages through the received side by granter', async () => {
    for (const height of [150, 300]) {
      const all = await walk(BIG_GRANTEE, 'received', height, 400)
      const granters = all.map(({ granter }) => granter)
      expect(new Set(granters).size).toBe(granters.length)
      expect(all.every(({ grantee }) => grantee === BIG_GRANTEE)).toBe(true)
      expect(all).toEqual(expected(BIG_GRANTEE, 'received', height))
    }
    expect(expected(BIG_GRANTEE, 'received', 300)).toHaveLength(1125)
  })

  it('returns undefined after the last page and for unknown addresses', async () => {
    const { env } = makeEnv(300)
    expect(
      await env.getFeegrantAllowances(BIG_GRANTER, 'granted', {
        startAfter: 'xion1grantee99999',
      })
    ).toBeUndefined()
    expect(await env.getFeegrantAllowances('xion1nobody')).toBeUndefined()
  })

  it('rejects limits outside 1 to the maximum and unknown types', async () => {
    const { env } = makeEnv(300)
    for (const limit of [0, -1, 1.5, NaN, FEEGRANT_ALLOWANCES_MAX_LIMIT + 1]) {
      await expect(
        env.getFeegrantAllowances(BIG_GRANTER, 'granted', { limit })
      ).rejects.toThrow(
        `limit must be an integer between 1 and ${FEEGRANT_ALLOWANCES_MAX_LIMIT}`
      )
    }
    await expect(
      env.getFeegrantAllowances(BIG_GRANTER, 'other' as any)
    ).rejects.toThrow('type must be "granted" or "received"')
  })
})
