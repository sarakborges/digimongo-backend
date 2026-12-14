import { Injectable, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { DatabaseService } from '../database/database.service.js'
import { PlayersService } from './players.service.js'

type InventoryRow = {
  category_id: string
  category_name: string
  item_id: string
  item_name: string
  action_key: string | null
  action_enabled: boolean
  quantity: number
  max_quantity: number | null
}

type CatalogItemRow = {
  id: string
  max_quantity: number | null
}

type InventoryGrantRow = {
  quantity: number
}

type InventoryCategory = {
  id: string
  name: string
  items: {
    id: string
    name: string
    action: string | null
    actionEnabled: boolean
    quantity: number
    maxQuantity: number | null
  }[]
}

@Injectable()
export class PlayerItemsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService
  ) {}

  async getInventory(userId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const result = await this.database.query<InventoryRow>(
      `SELECT
         category.id AS category_id,
         category.name AS category_name,
         item.id AS item_id,
         item.name AS item_name,
         item.action_key,
         item.action_enabled,
         COALESCE(inventory.quantity, 0) AS quantity,
         item.max_quantity
       FROM item_categories category
       JOIN items item ON item.category_id = category.id
       LEFT JOIN player_inventory inventory
         ON inventory.item_id = item.id
        AND inventory.player_id = $1
       WHERE category.enabled = TRUE
         AND item.enabled = TRUE
       ORDER BY category.sort_order, category.name, item.sort_order, item.name`,
      [playerId]
    )

    const categories = new Map<string, InventoryCategory>()

    for (const row of result.rows) {
      let category = categories.get(row.category_id)

      if (!category) {
        category = {
          id: row.category_id,
          name: row.category_name,
          items: []
        }
        categories.set(row.category_id, category)
      }

      category.items.push({
        id: row.item_id,
        name: row.item_name,
        action: row.action_key,
        actionEnabled: row.action_enabled,
        quantity: Number(row.quantity),
        maxQuantity:
          row.max_quantity === null ? null : Number(row.max_quantity)
      })
    }

    return { categories: [...categories.values()] }
  }

  async grantItem(
    client: PoolClient,
    playerId: string,
    itemId: string,
    quantity: number
  ) {
    const itemResult = await client.query<CatalogItemRow>(
      'SELECT id, max_quantity FROM items WHERE id = $1 AND enabled = TRUE',
      [itemId]
    )
    const item = itemResult.rows[0]

    if (!item) {
      throw new NotFoundException('Item não encontrado no catálogo.')
    }

    const grantResult = await client.query<InventoryGrantRow>(
      `INSERT INTO player_inventory (player_id, item_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (player_id, item_id) DO UPDATE
       SET quantity = CASE
         WHEN $4::integer IS NULL THEN player_inventory.quantity + EXCLUDED.quantity
         ELSE LEAST($4::integer, player_inventory.quantity + EXCLUDED.quantity)
       END,
       updated_at = NOW()
       WHERE $4::integer IS NULL OR player_inventory.quantity < $4::integer
       RETURNING quantity`,
      [playerId, itemId, quantity, item.max_quantity]
    )
    const inventory = grantResult.rows[0]

    if (!inventory) return null

    return {
      itemId,
      granted: quantity,
      quantity: Number(inventory.quantity),
      maxQuantity:
        item.max_quantity === null ? null : Number(item.max_quantity)
    }
  }
}
