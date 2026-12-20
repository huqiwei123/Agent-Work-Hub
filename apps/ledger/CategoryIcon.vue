<script setup lang="ts">
import { BadgeDollarSign, BookOpen, BriefcaseBusiness, BusFront, CircleEllipsis, Clapperboard, Coffee, Gift, HeartHandshake,
  HeartPulse, House, Landmark, Plane, ShoppingBag, TrendingUp, Utensils, Wallet } from 'lucide-vue-next'
import type { Category } from './book'
defineProps<{ category?: Category }>()
const icons: Record<string, typeof Coffee> = {
  餐饮: Utensils, 交通: BusFront, 购物: ShoppingBag, 住房: House, 娱乐: Clapperboard, 医疗: HeartPulse,
  学习: BookOpen, 旅行: Plane, 人情: HeartHandshake, 工资: BriefcaseBusiness, 奖金: Gift, 兼职: BadgeDollarSign,
  理财: TrendingUp, 其他支出: CircleEllipsis, 其他收入: Landmark,
}
</script>

<template>
  <span class="money-icon" :style="{ '--cat': category?.color || '#4484df' }">
    <component :is="icons[category?.icon || ''] || Wallet" />
  </span>
</template>

<style scoped>
.money-icon {
  flex: none; display: inline-grid; place-items: center; width: var(--icon-size,36px); height: var(--icon-size,36px);
  border-radius: 12px; color: color-mix(in srgb, var(--cat) 85%, var(--ink)); background: color-mix(in srgb, var(--cat) 14%, transparent);
}
.money-icon svg { width: 52%; height: 52% }
</style>
