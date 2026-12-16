export interface PricingRule {
  id: string;
  org_id?: string | null;
  provider_id: string;
  model: string;
  unit_type: 'token' | 'message' | 'minute' | 'segment';
  input_price_per_unit: string | number; // pg returns numeric as string
  output_price_per_unit: string | number;
  cached_input_price_per_unit?: string | number;
  effective_from: Date;
  effective_to: Date | null;
}

export interface UsageEvent {
  id: string;
  org_id: string;
  team_id: string;
  project_id: string | null;
  api_key_id: string;
  provider_id: string;
  model: string;
  endpoint: string;
  input_units: number;
  output_units: number;
  status_code: number;
  latency_ms: number;
  provider_request_id: string | null;
  metadata: any;
  created_at: Date;
}
