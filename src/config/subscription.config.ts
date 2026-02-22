// Subscription tier feature configuration
// Based on BUSINESS_PLAN.md pricing strategy

export type SubscriptionTier = 'FREE' | 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS'
export type BillingCycle = 'MONTHLY' | 'YEARLY'

export interface TierFeatures {
  maxEvents: number // -1 = unlimited
  maxParticipants: number
  maxDateOptions: number
  retentionDays: number // -1 = unlimited
  calendarSync: boolean
  recurringEvents: boolean
  smartReminders: boolean
  exportFormats: string[]
  customBranding: boolean | 'basic' | 'full'
  teamMembers: number // -1 = unlimited
  showAds: boolean
  prioritySupport: 'community' | 'email_48h' | 'email_24h' | 'dedicated'
  customUrl: boolean
  eventTemplates: number // -1 = unlimited
}

export const TIER_FEATURES: Record<SubscriptionTier, TierFeatures> = {
  FREE: {
    maxEvents: 10,
    maxParticipants: 100,
    maxDateOptions: 20,
    retentionDays: 90,
    calendarSync: false,
    recurringEvents: false,
    smartReminders: false,
    exportFormats: [],
    customBranding: false,
    teamMembers: 0,
    showAds: true,
    prioritySupport: 'community',
    customUrl: false,
    eventTemplates: 0,
  },
  PRO_PERSONAL: {
    maxEvents: -1, // Unlimited
    maxParticipants: 200,
    maxDateOptions: 30,
    retentionDays: 365,
    calendarSync: true,
    recurringEvents: true,
    smartReminders: true,
    exportFormats: ['csv'],
    customBranding: false,
    teamMembers: 0,
    showAds: false,
    prioritySupport: 'email_48h',
    customUrl: false,
    eventTemplates: 5,
  },
  PRO_TEAM: {
    maxEvents: -1,
    maxParticipants: 500,
    maxDateOptions: 50,
    retentionDays: 365,
    calendarSync: true,
    recurringEvents: true,
    smartReminders: true,
    exportFormats: ['csv', 'excel', 'pdf'],
    customBranding: 'basic',
    teamMembers: 10,
    showAds: false,
    prioritySupport: 'email_24h',
    customUrl: true,
    eventTemplates: 20,
  },
  PRO_BUSINESS: {
    maxEvents: -1,
    maxParticipants: 1000,
    maxDateOptions: 100,
    retentionDays: -1, // Unlimited
    calendarSync: true,
    recurringEvents: true,
    smartReminders: true,
    exportFormats: ['csv', 'excel', 'pdf', 'api'],
    customBranding: 'full',
    teamMembers: -1, // Unlimited
    showAds: false,
    prioritySupport: 'dedicated',
    customUrl: true,
    eventTemplates: -1,
  },
}

// Pricing in satang (100 satang = 1.00 THB)
export const PRICING: Record<'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS', Record<BillingCycle, number>> = {
  PRO_PERSONAL: {
    MONTHLY: 14900, // 149.00 THB
    YEARLY: 149000, // 1,490.00 THB (17% discount)
  },
  PRO_TEAM: {
    MONTHLY: 49900, // 499.00 THB
    YEARLY: 499000, // 4,990.00 THB
  },
  PRO_BUSINESS: {
    MONTHLY: 149900, // 1,499.00 THB
    YEARLY: 1499000, // 14,990.00 THB
  },
}

// Display pricing in THB
export const PRICING_DISPLAY = {
  PRO_PERSONAL: {
    MONTHLY: 149,
    YEARLY: 1490,
    yearlyMonthlyEquivalent: 124, // ~124 THB/month when billed yearly
  },
  PRO_TEAM: {
    MONTHLY: 499,
    YEARLY: 4990,
    yearlyMonthlyEquivalent: 416,
  },
  PRO_BUSINESS: {
    MONTHLY: 1499,
    YEARLY: 14990,
    yearlyMonthlyEquivalent: 1249,
  },
}

// Tier display names in Thai
export const TIER_NAMES: Record<SubscriptionTier, { short: string; full: string }> = {
  FREE: { short: 'Free', full: 'ฟรี' },
  PRO_PERSONAL: { short: 'Pro', full: 'Pro Personal' },
  PRO_TEAM: { short: 'Team', full: 'Pro Team' },
  PRO_BUSINESS: { short: 'Business', full: 'Pro Business' },
}

// Feature display names in Thai
export const FEATURE_NAMES: Record<keyof TierFeatures, string> = {
  maxEvents: 'จำนวนกิจกรรม',
  maxParticipants: 'ผู้เข้าร่วม/กิจกรรม',
  maxDateOptions: 'ตัวเลือกวันที่',
  retentionDays: 'เก็บข้อมูล',
  calendarSync: 'ซิงค์ปฏิทิน',
  recurringEvents: 'กิจกรรมซ้ำ',
  smartReminders: 'การแจ้งเตือนอัจฉริยะ',
  exportFormats: 'ส่งออกข้อมูล',
  customBranding: 'แบรนด์เอง',
  teamMembers: 'สมาชิกทีม',
  showAds: 'โฆษณา',
  prioritySupport: 'การสนับสนุน',
  customUrl: 'URL กำหนดเอง',
  eventTemplates: 'เทมเพลตกิจกรรม',
}

// Helper functions
export function getTierFeatures(tier: SubscriptionTier): TierFeatures {
  return TIER_FEATURES[tier]
}

export function getPrice(tier: 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS', cycle: BillingCycle): number {
  return PRICING[tier][cycle]
}

export function formatPrice(satang: number): string {
  return (satang / 100).toFixed(2)
}

export function isFeatureAvailable(
  tier: SubscriptionTier,
  feature: keyof TierFeatures
): boolean {
  const features = TIER_FEATURES[tier]
  const value = features[feature]

  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (Array.isArray(value)) return value.length > 0
  return !!value
}

export function getFeatureLimit(
  tier: SubscriptionTier,
  feature: 'maxEvents' | 'maxParticipants' | 'maxDateOptions' | 'teamMembers' | 'eventTemplates'
): number | null {
  const value = TIER_FEATURES[tier][feature]
  return value === -1 ? null : value // null means unlimited
}
