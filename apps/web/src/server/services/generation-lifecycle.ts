import { AppError, type ErrorCode } from './errors';

const aiErrors: Partial<Record<ErrorCode, string>> = {
  AI_CONFIG_ERROR: '真实模型配置缺失或无效，请检查服务端环境变量',
  AI_OUTPUT_INVALID: '模型输出不符合要求的结构或章节数',
  AI_OUTPUT_TRUNCATED:
    '模型因输出长度上限而截断，本次未作为完整正文返回，请调整篇幅后手动重试',
  AI_AUTH_ERROR:
    'DeepSeek 密钥认证失败，请检查服务端 DEEPSEEK_API_KEY 并重启应用',
  AI_BALANCE_ERROR: 'DeepSeek API 账户余额不足，请检查 API 平台余额',
  AI_ACCESS_ERROR: 'DeepSeek 拒绝访问，请检查 API 密钥权限及服务可用区域',
  AI_REQUEST_ERROR:
    'DeepSeek 拒绝请求，请检查 AI_MODEL、模型权限及 JSON 输出支持',
  AI_RATE_LIMIT: 'DeepSeek 请求频率或并发受限，请稍后手动重试',
  AI_NETWORK_ERROR: '无法连接 DeepSeek，请检查应用所在环境的网络或代理配置',
};
export function classifyFailure(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof Error && Object.hasOwn(aiErrors, error.message)) {
    const code = error.message as ErrorCode;
    return new AppError(
      code,
      aiErrors[code]!,
      code === 'AI_CONFIG_ERROR' ? 503 : 502,
    );
  }
  return new AppError(
    'AI_PROVIDER_ERROR',
    '生成服务暂时不可用，请稍后重试',
    502,
  );
}

type RunRecorder = {
  finishRun(
    id: string,
    status: 'succeeded' | 'failed',
    durationMs: number,
    errorCode: string | null,
  ): Promise<void>;
};
export async function runRecordedGeneration<T>(
  recorder: RunRecorder,
  runId: string,
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
  requestSignal?: AbortSignal,
): Promise<T> {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = requestSignal
    ? AbortSignal.any([controller.signal, requestSignal])
    : controller.signal;
  let result: T;
  try {
    signal.throwIfAborted();
    result = await work(signal);
    signal.throwIfAborted();
  } catch (error) {
    const failure = requestSignal?.aborted
      ? new AppError('GENERATION_CANCELLED', '已取消生成', 499)
      : controller.signal.aborted
        ? new AppError('AI_TIMEOUT', '生成超时，请稍后重试', 504)
        : classifyFailure(error);
    try {
      await recorder.finishRun(
        runId,
        'failed',
        Date.now() - started,
        failure.code,
      );
    } catch {
      throw new AppError(
        'GENERATION_RECORD_ERROR',
        '生成失败且最终记录未能保存，请检查数据库',
        503,
      );
    }
    throw failure;
  } finally {
    clearTimeout(timeout);
  }
  try {
    await recorder.finishRun(runId, 'succeeded', Date.now() - started, null);
  } catch {
    throw new AppError(
      'GENERATION_RECORD_ERROR',
      '候选稿已生成，但最终记录未能保存，本次未返回成功',
      503,
    );
  }
  return result;
}
