import { ManuscriptPathSchema } from '@storyforge/ai/manuscript-schemas';
import {
  manuscriptService,
  respond,
  type ManuscriptContext,
} from '../../../../../../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ManuscriptContext) {
  return respond(async () =>
    manuscriptService.readSnapshot(
      ManuscriptPathSchema.parse(await context.params),
    ),
  );
}
