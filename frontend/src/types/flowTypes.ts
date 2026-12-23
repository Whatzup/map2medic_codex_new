export interface FlowServiceItem {
  id: string;
  title: string;
  subtitle: string;
  laymanTitle?: string;
  laymanSubtitle?: string;
  consumerGroupTitle?: string;
  searchSynonyms?: string;
  price: number;
  unit: string;
  category: 'injections' | 'wound' | 'vitals' | 'lab' | 'physio' | 'elder' | 'emergency_consult' | 'clinical_procedures' | 'daily_attendant' | 'recovery_physio' | 'diagnostics_pharmacy' | string;
  imageType: string;
  duration?: string;
  description?: string;
  includes?: string[];
}

export interface FlowCartItem {
  revision?:number;
  service: FlowServiceItem;
  quantity: number;
}

export interface FlowSpecialist {
  name: string;
  role: string;
  rating: number;
  reviewCount: number;
  experience: string;
  phone: string;
  avatarUrl: string;
  vehicle: string;
  plateNumber: string;
  distance: string;
  etaMinutes: number;
}

export interface FlowServiceProgressItem {
  id: string;
  title: string;
  category: string;
  status: 'pending' | 'in_progress' | 'completed';
  timeEstimate?: string;
}

export interface FlowChatMessage {
  id: string;
  sender: 'specialist' | 'user' | 'system';
  text: string;
  timestamp: string;
}

export type ScreenId = 1 | 2 | 3 | 4 | 5;

// Compatibility aliases for flow components
export type ServiceItem = FlowServiceItem;
export type CartItem = FlowCartItem;
export type Specialist = FlowSpecialist;
export type ServiceProgressItem = FlowServiceProgressItem;
export type ChatMessage = FlowChatMessage;
