/**
 * Content validation utilities for CMS and Import Hub.
 * Validates content fields before submission to ensure data quality.
 */

import { normalizeAndValidateUrl } from './url';
import { eventBoundCalendarDay, eventBoundIsDateOnly } from '@/lib/event-time';

export interface ValidationError {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
}

// Max lengths for common fields
const FIELD_LIMITS: Record<string, number> = {
  title: 255,
  name: 255,
  slug: 128,
  description: 5000,
  meta_title: 70,
  meta_description: 160,
  url: 2048,
  email: 254,
  phone: 30,
  category: 100,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isBlank = (value: unknown) => value === undefined || value === null || value === '';

/** Splits collected findings into the `ValidationResult` shape. */
function toResult(findings: ValidationError[]): ValidationResult {
  const errors = findings.filter((e) => e.severity === 'error');
  return {
    isValid: errors.length === 0,
    errors,
    warnings: findings.filter((e) => e.severity === 'warning'),
  };
}

/** Messages for one rule applied to a non-blank value, in a fixed order. */
function ruleMessages(rule: FieldRule, label: string, value: unknown): string[] {
  const strValue = String(value);
  const messages: string[] = [];

  if (rule.maxLength && strValue.length > rule.maxLength) {
    messages.push(
      `${label} must be ${rule.maxLength} characters or fewer (currently ${strValue.length})`,
    );
  }
  if (rule.minLength && strValue.length < rule.minLength) {
    messages.push(`${label} must be at least ${rule.minLength} characters`);
  }
  if (rule.pattern && !rule.pattern.test(strValue)) {
    messages.push(rule.patternMessage || `${label} has an invalid format`);
  }

  if (rule.type === 'url') {
    const result = normalizeAndValidateUrl(strValue);
    if (!result.ok) messages.push(result.reason);
  } else if (rule.type === 'email') {
    if (!EMAIL_RE.test(strValue)) messages.push(`${label} must be a valid email address`);
  } else if (rule.type === 'number') {
    const num = Number(value);
    if (isNaN(num)) {
      messages.push(`${label} must be a number`);
    } else {
      if (rule.min !== undefined && num < rule.min)
        messages.push(`${label} must be at least ${rule.min}`);
      if (rule.max !== undefined && num > rule.max)
        messages.push(`${label} must be at most ${rule.max}`);
    }
  }

  return messages;
}

/**
 * Validate a single field value against common rules.
 */
function validateField(field: string, value: unknown, rules: FieldRule[] = []): ValidationError[] {
  const errors: ValidationError[] = [];

  for (const rule of rules) {
    const label = rule.label || field;
    if (isBlank(value)) {
      if (rule.required) errors.push({ field, message: `${label} is required`, severity: 'error' });
      continue;
    }
    for (const message of ruleMessages(rule, label, value)) {
      errors.push({ field, message, severity: 'error' });
    }
  }

  return errors;
}

export interface FieldRule {
  required?: boolean;
  label?: string;
  maxLength?: number;
  minLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
  type?: 'string' | 'number' | 'url' | 'email' | 'date';
  min?: number;
  max?: number;
}

/**
 * Validate a slug format
 */
export function validateSlug(slug: string): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!slug) return errors;

  if (slug.length > FIELD_LIMITS.slug) {
    errors.push({
      field: 'slug',
      message: `Slug must be ${FIELD_LIMITS.slug} characters or fewer`,
      severity: 'error',
    });
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    errors.push({
      field: 'slug',
      message: 'Slug must contain only lowercase letters, numbers, and hyphens',
      severity: 'error',
    });
  }
  return errors;
}

/**
 * Generate a valid slug from a title string.
 */
export function generateSlug(title: string, maxLength: number = FIELD_LIMITS.slug): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Remove accents
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLength);
}

// --- Content type specific validators ---

/**
 * Validate venue data
 */
export function validateVenue(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  errors.push(
    ...validateField('name', data.name, [
      { required: true, label: 'Venue name', maxLength: FIELD_LIMITS.name, minLength: 2 },
    ]),
  );

  errors.push(...validateField('address', data.address, [{ label: 'Address', maxLength: 500 }]));

  errors.push(
    ...validateField('city', data.city, [{ label: 'City', maxLength: FIELD_LIMITS.name }]),
  );

  errors.push(
    ...validateField('country', data.country, [{ label: 'Country', maxLength: FIELD_LIMITS.name }]),
  );

  errors.push(
    ...validateField('website', data.website, [
      { label: 'Website', type: 'url', maxLength: FIELD_LIMITS.url },
    ]),
  );

  errors.push(
    ...validateField('email', data.email, [
      { label: 'Email', type: 'email', maxLength: FIELD_LIMITS.email },
    ]),
  );

  errors.push(
    ...validateField('phone', data.phone, [{ label: 'Phone', maxLength: FIELD_LIMITS.phone }]),
  );

  // Blank coordinates are skipped by validateField, so no guard is needed.
  errors.push(
    ...validateField('latitude', data.latitude, [
      { label: 'Latitude', type: 'number', min: -90, max: 90 },
    ]),
  );
  errors.push(
    ...validateField('longitude', data.longitude, [
      { label: 'Longitude', type: 'number', min: -180, max: 180 },
    ]),
  );

  // Mirrors venues_date_precision_ck, which would otherwise fail the save with a raw error.
  for (const [field, label] of [
    ['opened_on', 'Opening date'],
    ['closed_on', 'Closing date'],
  ] as const) {
    if (Boolean(data[field]) !== Boolean(data[`${field}_precision`])) {
      errors.push({
        field: data[field] ? `${field}_precision` : field,
        message: `${label} and how exact it is must be set together`,
        severity: 'error',
      });
    }
  }
  if (data.opened_on && data.closed_on && String(data.closed_on) < String(data.opened_on)) {
    errors.push({
      field: 'closed_on',
      message: 'Closing date must be after opening date',
      severity: 'error',
    });
  }

  return toResult(errors);
}

/**
 * Validate event data
 */
export function validateEvent(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  errors.push(
    ...validateField('title', data.title, [
      { required: true, label: 'Event title', maxLength: FIELD_LIMITS.title, minLength: 3 },
    ]),
  );

  errors.push(
    ...validateField('description', data.description, [
      { label: 'Description', maxLength: FIELD_LIMITS.description },
    ]),
  );

  // A datetime-local draft has no offset. The event editor leaves an unresolved
  // DST gap/fold (or missing timezone) in this form so Save cannot silently use
  // the operator's clock or clear an existing optional end date.
  let unresolvedEventTime = false;
  for (const key of ['start_date', 'end_date'] as const) {
    const value = data[key];
    if (
      typeof value === 'string' &&
      /\dT\d{2}:\d{2}/.test(value) &&
      !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    ) {
      unresolvedEventTime = true;
      errors.push({
        field: key,
        message: 'Confirm this date and time in the event timezone before saving.',
        severity: 'error',
      });
    }
  }

  // Validate dates only after resolving their timezone; comparing a draft in
  // the operator's zone would give a misleading chronological error.
  if (!unresolvedEventTime && data.start_date && data.end_date) {
    const start = new Date(data.start_date as string);
    const end = new Date(data.end_date as string);
    const bounds = {
      start_date: data.start_date as string,
      end_date: data.end_date as string,
      timezone: typeof data.timezone === 'string' ? data.timezone : null,
      field_provenance: data.field_provenance,
    };
    // Compare calendar days if either bound has date-only precision; midnight
    // UTC sentinels are not real end instants in the venue's timezone.
    const calendarOnly =
      eventBoundIsDateOnly(bounds, 'start_date') || eventBoundIsDateOnly(bounds, 'end_date');
    const reversed = calendarOnly
      ? eventBoundCalendarDay(bounds, 'end_date') < eventBoundCalendarDay(bounds, 'start_date')
      : end < start;
    if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && reversed) {
      errors.push({
        field: 'end_date',
        message: 'End date must be after start date',
        severity: 'error',
      });
    }
  }

  return toResult(errors);
}

/**
 * Validate personality data
 */
export function validatePersonality(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  errors.push(
    ...validateField('name', data.name, [
      { required: true, label: 'Name', maxLength: FIELD_LIMITS.name },
    ]),
  );

  if (data.birth_date && data.death_date) {
    const birth = new Date(data.birth_date as string);
    const death = new Date(data.death_date as string);
    if (!isNaN(birth.getTime()) && !isNaN(death.getTime()) && death <= birth) {
      errors.push({
        field: 'death_date',
        message: 'Death date must be after birth date',
        severity: 'error',
      });
    }
  }

  if (data.death_date && data.is_living === true) {
    errors.push({
      field: 'is_living',
      message: 'Marked as living but has a death date',
      severity: 'warning',
    });
  }

  return toResult(errors);
}

/**
 * Validate news article data
 */
export function validateNewsArticle(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  errors.push(
    ...validateField('title', data.title, [
      { required: true, label: 'Article title', maxLength: FIELD_LIMITS.title, minLength: 5 },
    ]),
  );

  errors.push(
    ...validateField('url', data.url, [
      { label: 'Article URL', type: 'url', maxLength: FIELD_LIMITS.url },
    ]),
  );

  return toResult(errors);
}

/**
 * Validate news source data
 */
export function validateNewsSource(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  errors.push(
    ...validateField('name', data.name, [
      { required: true, label: 'Source name', maxLength: FIELD_LIMITS.name, minLength: 2 },
    ]),
  );

  errors.push(
    ...validateField('url', data.url, [
      { required: true, label: 'Source URL', type: 'url', maxLength: FIELD_LIMITS.url },
    ]),
  );

  errors.push(
    ...validateField('category', data.category, [
      { required: true, label: 'Category', maxLength: FIELD_LIMITS.category },
    ]),
  );

  errors.push(
    ...validateField('fetch_frequency', data.fetch_frequency, [
      { label: 'Fetch frequency', type: 'number', min: 30, max: 10080 },
    ]),
  );

  return toResult(errors);
}

/**
 * Validate CMS content data
 */
export function validateCMSContent(data: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];

  // Title can be JSONB or string
  const title = data.title;
  if (!title) {
    errors.push({ field: 'title', message: 'Title is required', severity: 'error' });
  } else if (typeof title === 'object' && title !== null) {
    const titleObj = title as Record<string, string>;
    if (!titleObj.en || titleObj.en.trim().length === 0) {
      errors.push({ field: 'title', message: 'English title is required', severity: 'error' });
    }
    Object.entries(titleObj).forEach(([lang, text]) => {
      if (typeof text === 'string' && text.length > FIELD_LIMITS.title) {
        errors.push({
          field: `title.${lang}`,
          message: `Title (${lang}) must be ${FIELD_LIMITS.title} characters or fewer`,
          severity: 'error',
        });
      }
    });
  } else if (typeof title === 'string' && title.length > FIELD_LIMITS.title) {
    errors.push({
      field: 'title',
      message: `Title must be ${FIELD_LIMITS.title} characters or fewer`,
      severity: 'error',
    });
  }

  // Slug validation
  if (data.slug) {
    errors.push(...validateSlug(String(data.slug)));
  }

  // Meta SEO validation
  if (data.meta_title) {
    errors.push(
      ...validateField('meta_title', data.meta_title, [
        { label: 'Meta title', maxLength: FIELD_LIMITS.meta_title },
      ]),
    );
  }

  if (data.meta_description) {
    errors.push(
      ...validateField('meta_description', data.meta_description, [
        { label: 'Meta description', maxLength: FIELD_LIMITS.meta_description },
      ]),
    );
  }

  return toResult(errors);
}

/**
 * Validate an import CSV row against expected schema.
 * Returns validation result for each row.
 */
export function validateImportRow(
  row: Record<string, string>,
  rowIndex: number,
  _contentType: string,
  requiredFields: string[] = [],
): ValidationError[] {
  const errors: ValidationError[] = [];

  // Check required fields
  for (const field of requiredFields) {
    if (!row[field] || row[field].trim() === '') {
      errors.push({
        field,
        message: `Row ${rowIndex + 1}: Missing required field "${field}"`,
        severity: 'error',
      });
    }
  }

  // Type-specific field validation
  for (const [key, value] of Object.entries(row)) {
    if (!value || value.trim() === '') continue;

    // URL fields
    if (key.toLowerCase().includes('url') || key.toLowerCase().includes('website')) {
      if (!normalizeAndValidateUrl(value).ok) {
        errors.push({
          field: key,
          message: `Row ${rowIndex + 1}: "${key}" contains an invalid URL`,
          severity: 'warning',
        });
      }
    }

    // Email fields
    if (key.toLowerCase().includes('email')) {
      if (!EMAIL_RE.test(value)) {
        errors.push({
          field: key,
          message: `Row ${rowIndex + 1}: "${key}" contains an invalid email`,
          severity: 'warning',
        });
      }
    }

    // Coordinate fields
    if (key === 'latitude' || key === 'lat') {
      const num = Number(value);
      if (isNaN(num) || num < -90 || num > 90) {
        errors.push({
          field: key,
          message: `Row ${rowIndex + 1}: Latitude must be between -90 and 90`,
          severity: 'error',
        });
      }
    }
    if (key === 'longitude' || key === 'lng' || key === 'lon') {
      const num = Number(value);
      if (isNaN(num) || num < -180 || num > 180) {
        errors.push({
          field: key,
          message: `Row ${rowIndex + 1}: Longitude must be between -180 and 180`,
          severity: 'error',
        });
      }
    }

    // Excessive length check
    if (value.length > 10000) {
      errors.push({
        field: key,
        message: `Row ${rowIndex + 1}: "${key}" value is unusually long (${value.length} characters)`,
        severity: 'warning',
      });
    }
  }

  return errors;
}

/**
 * Validate a full CSV import batch.
 */
export function validateImportBatch(
  rows: Record<string, string>[],
  contentType: string,
  requiredFields: string[] = [],
): ValidationResult {
  const allErrors: ValidationError[] = [];

  if (rows.length === 0) {
    allErrors.push({ field: 'data', message: 'No data rows found in the file', severity: 'error' });
    return { isValid: false, errors: allErrors, warnings: [] };
  }

  for (let i = 0; i < rows.length; i++) {
    allErrors.push(...validateImportRow(rows[i], i, contentType, requiredFields));
  }

  // Check for duplicates within the batch
  const uniqueKeys = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = Object.values(row).join('|').toLowerCase();
    if (!uniqueKeys.has(key)) {
      uniqueKeys.set(key, []);
    }
    uniqueKeys.get(key)!.push(index + 1);
  });

  for (const [, indices] of uniqueKeys) {
    if (indices.length > 1) {
      allErrors.push({
        field: 'duplicate',
        message: `Duplicate rows detected at lines: ${indices.join(', ')}`,
        severity: 'warning',
      });
    }
  }

  return toResult(allErrors);
}
