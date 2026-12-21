import { respond } from '../../../../../server/http';
import {
  readShotVideo,
  requireLocalShotRequest,
  stopShotVideo,
  streamShotVideo,
} from '../../../../../server/services/shot-video';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const kind =
    query.get('image') === '1'
      ? 'image'
      : query.get('video') === '1'
        ? 'video'
        : null;
  if (!kind) {
    return respond(() => {
      requireLocalShotRequest(request);
      return readShotVideo(id);
    });
  }
  try {
    requireLocalShotRequest(request);
    return await streamShotVideo(id, kind, request);
  } catch (error) {
    return respond(() => {
      throw error;
    });
  }
}

export const HEAD = GET;

export async function DELETE(request: Request, { params }: Context) {
  return respond(async () => {
    requireLocalShotRequest(request, true);
    return stopShotVideo((await params).id);
  });
}
