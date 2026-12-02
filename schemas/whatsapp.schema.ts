import { z } from "zod";

export const whatsappDestinationTypeSchema = z.enum([
  "PHONE_NUMBER",
  "CLOUD_RECIPIENT",
  "CHANNEL_OR_GROUP",
]);

export const upsertWhatsAppConnectionSchema = z.object({
  workspaceId: z.string().min(1, "Workspace is required"),
  phoneNumberId: z
    .string()
    .trim()
    .min(5, "Phone Number ID must be at least 5 characters")
    .max(64, "Phone Number ID is too long")
    .regex(/^[A-Za-z0-9_-]+$/, "Phone Number ID contains invalid characters"),
  businessAccountId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  displayPhoneNumber: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  accessToken: z
    .string()
    .trim()
    .max(1024)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  webhookVerifyToken: z
    .string()
    .trim()
    .max(256)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  isEnabled: z.boolean().default(true),
  autoDeliveryEnabled: z.boolean().default(true),
});

export const toggleWhatsAppAutoDeliverySchema = z.object({
  workspaceId: z.string().min(1),
  autoDeliveryEnabled: z.boolean(),
  isEnabled: z.boolean().optional(),
});

export const createWhatsAppDestinationSchema = z.object({
  workspaceId: z.string().min(1),
  label: z
    .string()
    .trim()
    .min(2, "Label must be at least 2 characters")
    .max(80, "Label cannot exceed 80 characters"),
  destinationType: whatsappDestinationTypeSchema.default("PHONE_NUMBER"),
  recipientValue: z
    .string()
    .trim()
    .min(4, "Recipient identifier is required")
    .max(128, "Recipient identifier is too long"),
  capabilityNotes: z
    .string()
    .trim()
    .max(280)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  isActive: z.boolean().default(true),
});

export const toggleWhatsAppDestinationSchema = z.object({
  workspaceId: z.string().min(1),
  destinationId: z.string().min(1),
  isActive: z.boolean(),
});

export const deleteWhatsAppDestinationSchema = z.object({
  workspaceId: z.string().min(1),
  destinationId: z.string().min(1),
});

export const sendTestWhatsAppMessageSchema = z.object({
  workspaceId: z.string().min(1),
  destinationId: z.string().min(1),
  customMessage: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
});

export const sendReportWhatsAppSchema = z.object({
  workspaceId: z.string().min(1),
  reportId: z.string().min(1),
  destinationIds: z.array(z.string().min(1)).optional(),
});

export type WhatsAppDestinationTypeInput = z.infer<
  typeof whatsappDestinationTypeSchema
>;
export type UpsertWhatsAppConnectionInput = z.infer<
  typeof upsertWhatsAppConnectionSchema
>;
export type CreateWhatsAppDestinationInput = z.infer<
  typeof createWhatsAppDestinationSchema
>;
