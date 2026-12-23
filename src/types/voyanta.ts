export interface UserPreferences {
  currency: string;
  travelType: string;
  accommodationPreference: string;
  foodPreference: string;
  transportPreference: string;
  accessibilityNeeds: string;
  interests: string[];
  emailNotifications: boolean;
  weatherAlerts: boolean;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  canAdmin?: boolean;
  roleName: 'user' | 'curator' | 'admin' | string;
  homeCity: string | null;
  bio: string | null;
  avatarUrl: string | null;
  preferences: UserPreferences;
  isActive: boolean;
  hasPassword: boolean;
  authProvider: 'google' | 'password';
}

export interface DestinationItem {
  id: number;
  slug: string;
  name: string;
  stateRegion: string | null;
  country: string;
  latitude: number;
  longitude: number;
  summary: string | null;
  imageUrl: string | null;
  imageCredit: string | null;
  imageSourceUrl: string | null;
  providerSource: string;
  externalId: string;
  isFeatured: boolean;
  isTrending: boolean;
  seasonTag: string | null;
}

export interface PlaceItem {
  discoverySource?: 'provider';
  retrievedAt?: string;
  sourceUrl?: string;
  menuUrl?: string;
  id: number;
  canonicalKey: string;
  primaryProvider: string;
  externalId: string;
  name: string;
  normalizedName: string;
  category: string;
  destinationId: number | null;
  city: string | null;
  country: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  phone: string | null;
  website: string | null;
  bookingUrl: string | null;
  stayType?: string;
  officialUrl?: string;
  photoSource?: string;
  menuItems?: string[];
  openingHours: string | null;
  cuisine: string | null;
  facilities: string[];
  entryFee: string | null;
  priceInfo: string | null;
  rating: number | null;
  reviewCount: number | null;
  description: string | null;
  imageUrl: string | null;
  imageCredit: string | null;
  imageLicense: string | null;
  isVerified: boolean;
  distanceKm?: number | null;
}

export interface DailyWeather {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationProb: number;
  weatherCode: number;
  condition: string;
  sunrise: string;
  sunset: string;
  uvIndexMax: number;
}

export interface WeatherForecast {
  latitude: number;
  longitude: number;
  timezone: string;
  currentTimeIso: string;
  currentTempC: number;
  feelsLikeC: number;
  windKmh: number;
  humidityPercent: number;
  condition: string;
  daily: DailyWeather[];
  source: string;
  attributionUrl: string;
}

export interface BestTimeAnalysis {
  recommendedSlot: 'Morning' | 'Afternoon' | 'Evening' | 'Flexible';
  recommendedWindow: string;
  reasoning: string;
  weatherEvidence: string;
  hoursEvidence: string;
  limitations: string;
  sources: string[];
}

export interface SavedItem {
  place?: PlaceItem | null;
  destination?: DestinationItem | null;
  id: number;
  userId: number;
  placeId: number | null;
  destinationId: number | null;
  itemType: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ItineraryActivity {
  id?: number;
  timeSlot: 'morning' | 'afternoon' | 'evening' | 'stay' | string;
  title: string;
  placeId: number | null;
  placeName: string;
  category: string;
  address: string;
  latitude: number;
  longitude: number;
  durationMinutes: number;
  estimatedCost: string;
  notes: string;
  sourceAttribution: string;
}

export interface ItineraryDay {
  id?: number;
  dayNumber: number;
  date: string;
  theme: string;
  weatherNote: string;
  transfers?: string[];
  activities: ItineraryActivity[];
}

export interface TripRecord {
  id: number;
  title: string;
  originCity: string;
  destinationName: string;
  additionalDestinations?: string[];
  roundTrip?: boolean;
  startDate: string;
  endDate: string;
  adults: number;
  children: number;
  budgetAmount: number;
  currency: string;
  travelType: string;
  transportPreference: string;
  accommodationPreference: string;
  foodPreference: string;
  interests: string[];
  specialRequirements: string | null;
  status: 'planned' | 'upcoming' | 'completed';
  summary: string | null;
  budgetBreakdown: Array<{
    category: string;
    projectedCost?: number;
    dailyEstimates?: number[];
    estimatedRange: string;
    daily?: string[];
    notes: string;
  }>;
  practicalTips: string[];
  days: ItineraryDay[];
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  linkUrl: string | null;
  createdAt: string;
}
