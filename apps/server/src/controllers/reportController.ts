import type { Request as ExpressRequest } from "express";
import { Body, Controller, Post, Request, Route, SuccessResponse } from "tsoa";
import { env } from "../env";
import { deliverReport, ReportLimiter } from "../lib/reports";

interface ReportBody {
  message: string;
  path: string;
  appVersion: string;
  platform: string;
}

const limiter = new ReportLimiter();

@Route("reports")
export class ReportController extends Controller {
  @Post("/")
  @SuccessResponse("204", "Delivered")
  public async submitReport(
    @Body() body: ReportBody,
    @Request() request: ExpressRequest,
  ): Promise<void> {
    // Do not trust caller-supplied X-Forwarded-For on this public endpoint.
    limiter.check(request.socket.remoteAddress ?? "unknown");
    await deliverReport(body, env.SLACK_REPORT_WEBHOOK_URL);
    this.setStatus(204);
  }
}
