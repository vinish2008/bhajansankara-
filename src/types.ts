export type LangCode = 'ta' | 'en' | 'sa' | 'hi';

export type ViewId = 'home' | 'slots' | 'events' | 'gallery' | 'lyrics' | 'seva' | 'admin';

export interface CalendarSlot {
  id: number;
  slot_date: string;
  slot_time: string;
  status: 'available' | 'pending' | 'confirmed';
  request_id: number | null;
}

export interface PublicRequestSummary {
  id: number;
  request_code: string;
  requester_name: string;
  concept_title: string;
  slot_date: string;
  slot_time: string;
  venue: string;
  status: 'pending' | 'approved' | 'confirmed' | 'rejected';
  admin_note: string;
  payment_unlocked: boolean;
  payment_mode: string | null;
  payment_ref: string;
  paid: boolean;
}

export interface AdminRequest extends PublicRequestSummary {
  requester_email: string;
  phone: string;
  notes: string;
  created_at: string;
  approved_at: string | null;
}

export interface EmailLog {
  id: number;
  request_id: number;
  recipient_email: string;
  subject: string;
  admin_note: string;
  smtp_status: string;
  error_detail: string;
  sent_at: string;
}

export interface ConcertEvent {
  id: number;
  title: string;
  event_date_label: string;
  venue: string;
  program: string;
  notes: string;
  source_request_id: number | null;
  created_at: string;
}

export interface GalleryItem {
  id: number;
  title: string;
  category: string;
  location: string;
  date_label: string;
  songs: string;
  description: string;
  image_url: string;
  video_url: string;
  media_type?: 'photo' | 'video';
  is_visible?: boolean;
  is_featured?: boolean;
  display_order?: number;
  created_at: string;
}

export interface LyricItem {
  id: number;
  title: string;
  language: string;
  metadata: string;
  lyrics_text: string;
  created_at: string;
}

export interface SevaRecord {
  id: number;
  seva_code: string;
  category: string;
  amount: number;
  donor_name: string;
  donor_email?: string;
  phone: string;
  sankalpam: string;
  upi_txn_id: string;
  created_at: string;
}

export interface SevaEmailStatus {
  sent: boolean;
  smtp_status: string;
  subject: string;
  error_detail: string;
}

export type SevaCreateResponse = SevaRecord & {
  email?: SevaEmailStatus;
};

export interface BootstrapData {
  db_mode: string;
  calendar_slots: CalendarSlot[];
  public_requests: PublicRequestSummary[];
  events: ConcertEvent[];
  gallery: GalleryItem[];
  lyrics: LyricItem[];
  seva_ledger: SevaRecord[];
}

export interface AdminSnapshot {
  requests: AdminRequest[];
  email_logs: EmailLog[];
  seva_ledger: SevaRecord[];
}
