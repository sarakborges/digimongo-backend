import {
  BadRequestException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import type { PoolClient } from 'pg'
import { DatabaseService } from '../database/database.service.js'
import itemCategories from '../catalogs/items/item-categories.json' with {
  type: 'json'
}
import itemCatalog from '../catalogs/items/items.json' with {
  type: 'json'
}
import { PlayersService } from './players.service.js'

type ItemCategory = {
  id: string
  name: string
  sortOrder?: number
  enabled?: boolean
}

type CatalogItem = {
  id: string
  categoryId: string
  name: string
  action?: string | null
  actionEnabled?: boolean
  maxQuantity?: number | null
  sortOrder?: number
  enabled?: boolean
}

type InventoryRow = {
  item_id: string
  quantity: number
}

type InventoryGrantRow = {
  quantity: number
}

const ITEM_CATEGORIES = itemCategories as unknown as ItemCategory[]
const ITEM_CATALOG = itemCatalog as unknown as CatalogItem[]

@Injectable()
export class PlayerItemsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService
  ) {}

  async getInventory(userId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const result = await this.database.query<InventoryRow>(
      'SELECT item_id, quantity FROM player_inventory WHERE player_id = $1',
      [playerId]
    )
    const quantities = new Map(
      result.rows.map((row) => [row.item_id, Number(row.quantity)])
    )

    const categories = ITEM_CATEGORIES.filter(
      (category) => category.enabled !== false
    )
      .sort(
        (first, second) => (first.sortOrder ?? 0) - (second.sortOrder ?? 0)
      )
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: ITEM_CATALOG.filter(
          (item) =>
            item.enabled !== false && item.categoryId === category.id
        )
          .sort(
            (first, second) => (first.sortOrder ?? 0) - (second.sortOrder ?? 0)
          )
          .map((item) => ({
            id: item.id,
            name: item.name,
            action: item.action ?? null,
            actionEnabled: item.actionEnabled ?? false,
            quantity: quantities.get(item.id) ?? 0,
            maxQuantity: item.maxQuantity ?? null
          }))
      }))

    return { categories }
  }

  async grantItem(
    client: PoolClient,
    playerId: string,
    itemId: string,
    quantity: number
  ) {
    const item = ITEM_CATALOG.find(
      (catalogItem) =>
        catalogItem.id === itemId && catalogItem.enabled !== false
    )

    if (!item) {
      throw new NotFoundException('Item não encontrado no catálogo.')
    }

    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new BadRequestException('Quantidade de item inválida.')
    }

    const playerResult = await client.query<{ id: string }>(
      'SELECT id FROM players WHERE id = $1 FOR UPDATE',
      [playerId]
    )
    if (!playerResult.rows[0]) {
      throw new NotFoundException('Jogador não encontrado.')
    }
    const currentResult = await client.query<InventoryRow>(
      'SELECT item_id, quantity FROM player_inventory WHERE player_id = $1 AND item_id = $2',
      [playerId, itemId]
    )
    const currentQuantity = Number(currentResult.rows[0]?.quantity ?? 0)
    const maxQuantity = item.maxQuantity ?? null
    const granted =
      maxQuantity === null
        ? quantity
        : Math.min(quantity, Math.max(0, maxQuantity - currentQuantity))

    if (granted <= 0) return null

    const result = await client.query<InventoryGrantRow>(
      `INSERT INTO player_inventory (player_id, item_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (player_id, item_id) DO UPDATE
       SET quantity = player_inventory.quantity + EXCLUDED.quantity,
           updated_at = NOW()
       RETURNING quantity`,
      [playerId, itemId, granted]
    )
    const inventory = result.rows[0]

    if (!inventory) return null

    return {
      itemId,
      granted,
      quantity: Number(inventory.quantity),
      maxQuantity
    }
  }
}
