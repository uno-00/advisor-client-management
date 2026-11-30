// Mock Client Updates: one message (+ optional picture) emailed to many clients at once — e.g. a fund value update
// or a holiday greeting. Sending needs the advisor's explicit confirmation (BR-SAFE-02); in Stage A it is simulated,
// so nothing leaves this computer.
import type { ClientUpdatesApi } from '@/services/contracts';
import type { ClientUpdate, ClientUpdateInput } from '@/types/modules';
import { validateUpload } from '@/lib/files';
import { unknownPlaceholders } from '@/lib/templates';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, invalid, notFound, rule } from './common';
import { getState, pushActivity, pushAudit } from './store';

export const MAX_UPDATE_RECIPIENTS = 1000;
export const UPDATE_IMAGE_TYPES = ['image/jpeg', 'image/png'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Only per-person placeholders make sense in one message to many people. */
const ALLOWED_VARS = ['first_name', 'advisor_name'];

function validate(input: ClientUpdateInput, forSending: boolean): Record<string, string[]> {
  const e: Record<string, string[]> = {};
  const subject = input.subject.trim();
  if (!subject) e.subject = ['Enter a subject.'];
  else if (subject.length > 150) e.subject = ['Keep the subject under 150 characters.'];

  const body = input.body.trim();
  if (!body) e.body = ['Write the message.'];
  else if (body.length > 5000) e.body = ['Keep the message under 5,000 characters.'];
  else {
    const text = `${input.subject}\n${input.body}`;
    const unknown = unknownPlaceholders(text);
    const used = [...text.matchAll(/{{\s*([a-z_]+)\s*}}/g)].map((m) => m[1]);
    const notAllowed = [...new Set(used.filter((v) => !ALLOWED_VARS.includes(v) && !unknown.includes(v)))];
    if (unknown.length) e.body = [`Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(', ')}.`];
    else if (notAllowed.length) e.body = [`Only {{first_name}} and {{advisor_name}} can be used in an update to many clients (not ${notAllowed.map((u) => `{{${u}}}`).join(', ')}).`];
  }

  if (input.image) {
    const img = input.image;
    const check = validateUpload({ name: img.name, size: img.sizeBytes, type: img.mimeType });
    if (!UPDATE_IMAGE_TYPES.includes(img.mimeType)) e.image = ['Use a JPG or PNG picture.'];
    else if (!check.ok) e.image = [check.error!];
    else if (img.sizeBytes > MAX_IMAGE_BYTES) e.image = ['The picture is larger than 5 MB.'];
    else if (!/^data:image\/(jpeg|png);base64,/.test(img.url) && !/^https:\/\//.test(img.url)) e.image = ['The picture could not be read. Choose it again.'];
  }

  const ids = [...new Set(input.recipientIds)];
  if (ids.length > MAX_UPDATE_RECIPIENTS) e.recipientIds = [`Choose at most ${MAX_UPDATE_RECIPIENTS} recipients.`];
  else if (forSending && ids.length === 0) e.recipientIds = ['Choose at least one client.'];
  else {
    const bad = ids.map(clientById).filter((c) => !c || c.archivedAt || !c.email);
    if (bad.length) e.recipientIds = [`${bad.length} selected ${bad.length === 1 ? 'person has' : 'people have'} no email address or ${bad.length === 1 ? 'is' : 'are'} archived. Remove them first.`];
  }
  return e;
}

function find(id: string): ClientUpdate {
  const u = getState().clientUpdates.find((x) => x.id === id);
  if (!u) throw notFound('Update');
  return u;
}

export const mockClientUpdates: ClientUpdatesApi = {
  list: () => simulate(() => [...getState().clientUpdates].sort((a, b) => (b.sentAt ?? b.createdAt).localeCompare(a.sentAt ?? a.createdAt)), 250),

  save: (input) =>
    simulate(() => {
      const errors = validate(input, false);
      if (Object.keys(errors).length) throw invalid(errors);
      const fields = { subject: input.subject.trim(), body: input.body.trim(), image: input.image, recipientIds: [...new Set(input.recipientIds)] };
      if (input.id) {
        const u = find(input.id);
        if (u.status !== 'draft') throw rule('BR-EML-01', 'A sent update can no longer be changed.');
        Object.assign(u, fields);
        return u;
      }
      const u: ClientUpdate = { id: uid('cu'), ...fields, status: 'draft', createdAt: new Date().toISOString() };
      getState().clientUpdates.unshift(u);
      return u;
    }, 350),

  send: (id, { confirmed }) =>
    simulate(() => {
      const u = find(id);
      if (u.status !== 'draft') throw rule('BR-EML-01', 'This update was already sent.');
      if (!confirmed) throw rule('BR-SAFE-02', 'Confirm before sending an update to your clients.');
      const errors = validate(u, true);
      if (Object.keys(errors).length) throw invalid(errors);
      u.status = 'sent';
      u.sentAt = new Date().toISOString();
      const n = u.recipientIds.length;
      pushActivity('email', `Update “${u.subject}” sent to ${n} ${n === 1 ? 'client' : 'clients'}`);
      pushAudit('Sent client update (simulated)', `${u.subject} · ${n} recipients`);
      return u;
    }, 600),

  remove: (id) =>
    simulate(() => {
      const u = find(id);
      if (u.status !== 'draft') throw rule('BR-EML-01', 'Sent updates are kept as history and cannot be deleted.');
      const s = getState();
      s.clientUpdates = s.clientUpdates.filter((x) => x.id !== id);
    }, 200),
};
