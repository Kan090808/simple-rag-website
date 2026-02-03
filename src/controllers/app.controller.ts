import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import path from "path";
import type { Request, Response } from "express";
import { GraphService } from "../services/graph.service";

@Controller()
export class AppController {
  constructor(private readonly graphService: GraphService) {}

  private getImageFormat(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    const formats: Record<string, string> = {
      ".jpg": "jpeg",
      ".jpeg": "jpeg",
      ".png": "png",
      ".gif": "gif",
      ".webp": "webp"
    };
    return formats[ext] || "jpeg";
  }

  @Get()
  index(@Res() res: Response) {
    return res.sendFile(path.join(process.cwd(), "templates", "index.html"));
  }

  @Post("api/chat")
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { fileSize: 16 * 1024 * 1024 }
    })
  )
  async chat(
    @Req() req: Request,
    @Body() body: any,
    @UploadedFile() file?: Express.Multer.File
  ) {
    const sessionId = (body?.session_id || req.ip) as string;
    const message = (body?.message || "").trim();
    const model = (body?.model || "claude-3-haiku").trim();
    const stream = String(body?.stream || "false").toLowerCase() === "true";

    if (!message) {
      throw new BadRequestException("訊息不能為空");
    }

    let imageBytes: Uint8Array | null = null;
    let imageFormat: string | null = null;

    if (file && file.originalname) {
      imageBytes = file.buffer;
      imageFormat = this.getImageFormat(file.originalname);
      console.log(`[${sessionId}] 圖片上傳: ${file.originalname}`);
    }

    const result = await this.graphService.chat({
      sessionId,
      message,
      model,
      stream,
      imageBytes,
      imageFormat
    });

    return {
      success: true,
      session_id: sessionId,
      message,
      response: result.aiResponse,
      model,
      has_image: Boolean(imageBytes),
      rag_sources: result.ragSources,
      history_length: result.newHistory.length,
      elapsed_ms: Math.round(result.elapsed * 1000)
    };
  }

  @Post("api/stream-chat")
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { fileSize: 16 * 1024 * 1024 }
    })
  )
  async streamChat(
    @Req() req: Request,
    @Res() res: Response,
    @Body() body: any,
    @UploadedFile() file?: Express.Multer.File
  ) {
    const sessionId = (body?.session_id || req.ip) as string;
    const message = (body?.message || "").trim();
    const model = (body?.model || "claude-3-haiku").trim();

    if (!message) {
      return res.status(400).json({ error: "訊息不能為空" });
    }

    let imageBytes: Uint8Array | null = null;
    let imageFormat: string | null = null;

    if (file && file.originalname) {
      imageBytes = file.buffer;
      imageFormat = this.getImageFormat(file.originalname);
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.setTimeout(0);

    let buffer = "";
    let flushTimer: NodeJS.Timeout | null = null;

    const flush = () => {
      if (!buffer) {
        return;
      }
      res.write(`data: ${buffer}\n\n`);
      buffer = "";
    };

    const scheduleFlush = () => {
      if (flushTimer) {
        return;
      }
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flush();
      }, 50);
    };

    try {
      await this.graphService.streamChat({
        sessionId,
        message,
        model,
        imageBytes,
        imageFormat,
        onToken: (token) => {
          buffer += token;
          if (buffer.length >= 40) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            flush();
          } else {
            scheduleFlush();
          }
        }
      });
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      flush();
      res.write("data: [完成]\n\n");
      return res.end();
    } catch (error) {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      flush();
      res.write(`data: [錯誤: ${String(error)}]\n\n`);
      return res.end();
    }
  }

  @Post("api/translate")
  async translate(@Body() body: any) {
    const text = (body?.text || "").trim();
    const sourceLanguage = body?.source_language || "auto";
    const targetLanguage = body?.target_language || "zh-TW";
    const model = (body?.model || "claude-3-haiku").trim();

    if (!text) {
      throw new BadRequestException("文本不能為空");
    }

    console.log(`[翻譯] ${model}: ${sourceLanguage} -> ${targetLanguage}: ${text.slice(0, 100)}...`);

    const startTime = Date.now();
    const result = await this.graphService.translate({
      text,
      sourceLanguage,
      targetLanguage,
      model
    });
    const elapsed = (Date.now() - startTime) / 1000;

    return {
      success: true,
      original: text,
      translated: result.translatedText,
      source_language: sourceLanguage,
      target_language: targetLanguage,
      model,
      terminology_count: result.terminologyCount,
      elapsed_ms: Math.round(elapsed * 1000)
    };
  }

  @Post("api/detect")
  async detect(@Body() body: any) {
    const text = (body?.text || "").trim();
    const model = (body?.model || "claude-3-haiku").trim();

    if (!text) {
      throw new BadRequestException("文本不能為空");
    }

    console.log(`[檢測] ${model}: 文本: ${text.slice(0, 100)}...`);

    const startTime = Date.now();
    const result = await this.graphService.detect({ text, model });
    const elapsed = (Date.now() - startTime) / 1000;

    return {
      success: true,
      original: text,
      detected_languages: result.detectedLanguages,
      tone_mood: result.toneMood,
      model,
      elapsed_ms: Math.round(elapsed * 1000)
    };
  }

  @Get("api/terminology")
  async getTerminology() {
    const mappings = await this.graphService.terminologyGet();
    return {
      success: true,
      mappings,
      count: Object.keys(mappings).length
    };
  }

  @Post("api/terminology")
  async addTerminology(@Body() body: any) {
    const original = (body?.original || "").trim();
    const translated = (body?.translated || "").trim();

    if (!original || !translated) {
      throw new BadRequestException("原文和翻譯不能為空");
    }

    const result = await this.graphService.terminologyAdd(original, translated);

    return {
      success: true,
      message: result.message,
      mappings: result.mappings
    };
  }

  @Delete("api/terminology")
  async deleteTerminology(@Body() body: any) {
    const original = (body?.original || "").trim();

    if (!original) {
      throw new BadRequestException("專有名詞不能為空");
    }

    try {
      const result = await this.graphService.terminologyDelete(original);
      return {
        success: true,
        message: result.message,
        mappings: result.mappings
      };
    } catch (error: any) {
      const statusCode = error?.statusCode || 500;
      throw new HttpException(error?.message || String(error), statusCode);
    }
  }

  @Post("api/clear")
  async clear(@Req() req: Request, @Body() body: any) {
    const sessionId = (body?.session_id || req.ip) as string;
    await this.graphService.clearHistory(sessionId);
    console.log(`[${sessionId}] 對話歷史已清除`);
    return { success: true };
  }

  @Post("api/process")
  async process(@Body() body: any) {
    const text = (body?.text || "").trim();
    const model = (body?.model || "claude-3-haiku").trim();
    const needTranslate = body?.need_translate || false;
    const sourceLanguage = (body?.source_language || "auto").trim();
    const targetLanguage = (body?.target_language || "zh-TW").trim();
    const needDetect = body?.need_detect || false;

    if (!text) {
      return { error: "文本不能為空" };
    }

    if (!needTranslate && !needDetect) {
      return { error: "至少需要選擇翻譯或檢測" };
    }

    console.log(`[處理] ${model}: 翻譯=${needTranslate}, 檢測=${needDetect}, 文本: ${text.slice(0, 100)}...`);

    const startTime = Date.now();
    const result = await this.graphService.process({
      text,
      model,
      needTranslate,
      sourceLanguage,
      targetLanguage,
      needDetect
    });
    const elapsed = (Date.now() - startTime) / 1000;

    return {
      success: true,
      original: text,
      translated_text: result.translatedText,
      terminology_count: result.terminologyCount,
      detected_languages: result.detectedLanguages,
      tone_mood: result.toneMood,
      model,
      elapsed_ms: Math.round(elapsed * 1000)
    };
  }

  @Get("api/health")
  async health() {
    return this.graphService.health();
  }
}
