import { respond } from '../../../../server/http';
import { createShotVideo } from '../../../../server/services/shot-video';

export const runtime = 'nodejs';

export function POST(request: Request) {
  return respond(() => createShotVideo(request), 202);
}
