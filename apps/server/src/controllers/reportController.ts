import { Body, Controller, Middlewares, Post, Route, SuccessResponse } from "tsoa";
import { env } from "../env";
import { deliverReport } from "../lib/reports";
import { reportRateLimit } from "../middleware/reportRateLimit";

interface ReportBody {
  message: string;
  path: string;
  appVersion: string;
  platform: string;
}

@Route("reports")
export class ReportController extends Controller {
  @Post("/")
  @Middlewares(reportRateLimit)
  @SuccessResponse("204", "Delivered")
  public async submitReport(@Body() body: ReportBody): Promise<void> {
    await deliverReport(body, env.SLACK_REPORT_WEBHOOK_URL);
    this.setStatus(204);
  }
}
