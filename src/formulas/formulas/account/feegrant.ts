import {
  AccountFormula,
  FEEGRANT_ALLOWANCES_DEFAULT_LIMIT,
  FEEGRANT_ALLOWANCES_MAX_LIMIT,
} from '@/types'

export const allowance: AccountFormula<any, { grantee: string }> = {
  docs: {
    description: 'retrieves the feegrant allowance for a specific grantee',
    args: [
      {
        name: 'grantee',
        description: 'address of the grantee to check allowance for',
        required: true,
        schema: {
          type: 'string',
        },
      },
    ],
  },
  compute: async ({ address, getFeegrantAllowance, args: { grantee } }) => {
    if (!grantee) {
      throw new Error('missing `grantee`')
    }

    return await getFeegrantAllowance(address, grantee)
  },
}

export const allowances: AccountFormula<
  any[],
  { type?: 'granted' | 'received'; limit?: string; startAfter?: string }
> = {
  docs: {
    description:
      'retrieves the active feegrant allowances for this account, ordered by ' +
      'the other address (grantee for "granted", granter for "received"). ' +
      'Without `limit` or `startAfter`, all allowances are returned if there ' +
      `are at most ${FEEGRANT_ALLOWANCES_MAX_LIMIT}; otherwise the request ` +
      'fails and must be paginated. With `limit` or `startAfter`, one page is ' +
      'returned: pass the grantee (or granter for "received") of the last ' +
      'item as `startAfter` to get the next page, and stop once a page has ' +
      'fewer than `limit` items. Not available over block or time ranges.',
    args: [
      {
        name: 'type',
        description:
          'type of allowances to retrieve: "granted" (default) or "received"',
        required: false,
        schema: {
          type: 'string',
          enum: ['granted', 'received'],
        },
      },
      {
        name: 'limit',
        description: `maximum number of allowances to return (default ${FEEGRANT_ALLOWANCES_DEFAULT_LIMIT} when paginating, max ${FEEGRANT_ALLOWANCES_MAX_LIMIT})`,
        required: false,
        schema: {
          type: 'integer',
          minimum: 1,
          maximum: FEEGRANT_ALLOWANCES_MAX_LIMIT,
        },
      },
      {
        name: 'startAfter',
        description:
          'return allowances whose grantee (or granter for "received") sorts ' +
          'after this address; set it to the last item of the previous page',
        required: false,
        schema: {
          type: 'string',
        },
      },
    ],
  },
  // A range query would preload every allowance event of the address across
  // the range, which is unbounded for large granters, so only single-block
  // queries are allowed.
  dynamic: true,
  compute: async ({
    address,
    getFeegrantAllowances,
    args: { type = 'granted', limit, startAfter },
  }) => {
    if (type !== 'granted' && type !== 'received') {
      throw new Error('type must be "granted" or "received"')
    }

    let parsedLimit: number | undefined
    if (limit !== undefined) {
      parsedLimit = /^\d+$/.test(limit) ? Number(limit) : NaN
      if (
        !Number.isInteger(parsedLimit) ||
        parsedLimit < 1 ||
        parsedLimit > FEEGRANT_ALLOWANCES_MAX_LIMIT
      ) {
        throw new Error(
          `limit must be an integer between 1 and ${FEEGRANT_ALLOWANCES_MAX_LIMIT}`
        )
      }
    }

    if (startAfter !== undefined && typeof startAfter !== 'string') {
      throw new Error('startAfter must be a single address')
    }

    // Paginated request: return one page.
    if (parsedLimit !== undefined || startAfter !== undefined) {
      return (
        (await getFeegrantAllowances(address, type, {
          limit: parsedLimit,
          startAfter,
        })) || []
      )
    }

    // Unpaginated request (the original API). Keep returning the full list
    // when it is small, but never load more than the maximum page: if there
    // are more allowances, fail and ask the caller to paginate instead of
    // silently returning a truncated list.
    const all =
      (await getFeegrantAllowances(address, type, {
        limit: FEEGRANT_ALLOWANCES_MAX_LIMIT,
      })) || []
    if (all.length === FEEGRANT_ALLOWANCES_MAX_LIMIT) {
      const last = all[all.length - 1]
      const more = await getFeegrantAllowances(address, type, {
        limit: 1,
        startAfter: type === 'granted' ? last.grantee : last.granter,
      })
      if (more?.length) {
        throw new Error(
          `this account has more than ${FEEGRANT_ALLOWANCES_MAX_LIMIT} ${type} ` +
            'allowances; use pagination: pass `limit` (max ' +
            `${FEEGRANT_ALLOWANCES_MAX_LIMIT}) and \`startAfter\` (the ` +
            `${type === 'granted' ? 'grantee' : 'granter'} of the last ` +
            'allowance of the previous page)'
        )
      }
    }

    return all
  },
}

export const has: AccountFormula<boolean, { grantee: string }> = {
  docs: {
    description:
      'checks if there is an active feegrant allowance for a specific grantee',
    args: [
      {
        name: 'grantee',
        description: 'address of the grantee to check allowance for',
        required: true,
        schema: {
          type: 'string',
        },
      },
    ],
  },
  compute: async ({ address, hasFeegrantAllowance, args: { grantee } }) => {
    if (!grantee) {
      throw new Error('missing `grantee`')
    }

    return await hasFeegrantAllowance(address, grantee)
  },
}
