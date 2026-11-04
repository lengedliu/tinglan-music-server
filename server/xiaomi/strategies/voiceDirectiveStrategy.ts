import { ICastStrategy, CastContext } from './castStrategy.js';
import { CastResult } from '../xiaomiAdapter.js';
import { miotRpcEngine, buildMiotCloudAuth } from '../../miotRpc.js';
import { voiceCommandService } from '../../voiceCommandService.js';

export class VoiceDirectiveCastStrategy implements ICastStrategy {
  public name = 'Voice_Directive_Fallback';
  public priority = 10;

  public canHandle(ctx: CastContext): boolean {
    // Only allow cloud voice search directive when explicitly configured as 'xiaoai_directive'.
    // In 'auto' or 'lan_stream' mode, falling back to cloud voice search ("播放 xxx") causes
    // XiaoAi to search its own cloud catalog for local NAS tracks and announce "找不到歌曲".
    if (ctx.castMode !== 'xiaoai_directive') return false;
    const miotAuth = buildMiotCloudAuth(ctx.miotConfig);
    return Boolean(ctx.miotConfig?.isLoggedIn && miotAuth && miotAuth.serviceToken && miotAuth.ssecurity);
  }

  private isMiotActionSuccess(res: any): boolean {
    if (!res) return false;
    if (res.code === 0) {
      if (res.result && typeof res.result.code === 'number' && res.result.code !== 0) {
        return false;
      }
      return true;
    }
    return false;
  }

  public async execute(ctx: CastContext): Promise<CastResult | null> {
    const { targetDevice, streamUrl, songTitle, songArtist, steps, nowStr, miotConfig } = ctx;
    const miotAuth = buildMiotCloudAuth(miotConfig);
    if (!miotAuth) return null;

    const songQuery = songArtist ? `${songArtist} 的 ${songTitle}` : (songTitle || '音乐');
    const directiveText = `播放 ${songQuery}`;

    try {
      console.log(`[CastStrategy][Voice] Sending Cloud Voice Directive (siid=7, aiid=4): "${directiveText}"`);
      // Register as system-dispatched query so VoiceCommandService never re-triggers on this cloud conversation record
      voiceCommandService.markSystemDispatchedQuery(directiveText);
      voiceCommandService.markSystemDispatchedQuery(songQuery);

      // Standard OH2P MIoT Spec Service 7 Action 4 requires [text, silentExecution(0)]
      const textDirectiveRes = await miotRpcEngine.executeAction(targetDevice, 7, 4, [directiveText, 0], miotAuth);

      if (this.isMiotActionSuccess(textDirectiveRes)) {
        steps.push({
          timestamp: nowStr(),
          step: 'MIOT_VOICE_DIRECTIVE',
          status: 'OK',
          statusCode: 200,
          message: `已通过小爱云端语音指令下发 (siid=7, aiid=4: ${directiveText})`
        });
        return {
          success: true,
          message: `已通过小爱语音指令播放【${songQuery}】`,
          protocol: 'XiaoAi Cloud Voice Directive (siid=7, aiid=4)',
          streamUrl,
          details: textDirectiveRes,
          steps
        };
      }
    } catch (err: any) {
      console.warn('[CastStrategy][Voice] Exception:', err.message);
    }
    return null;
  }
}

