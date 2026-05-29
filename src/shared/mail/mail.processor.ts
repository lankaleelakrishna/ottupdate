import { Process, Processor } from '@nestjs/bull';
import type { Job } from 'bull';
import { MailService } from './mail.service';

@Processor('mail')
export class MailProcessor {
  constructor(private readonly mailService: MailService) {}

  @Process('send-otp')
  async handleSendOtp(job: Job<{ email: string; otp: string }>) {
    console.log(`Processing send-otp job... Email: ${job.data.email}`);
    try {
      await this.mailService.sendOtp(job.data.email, job.data.otp);
      console.log(`OTP sent to ${job.data.email}`);
    } catch (error) {
      console.error(`Failed to send OTP to ${job.data.email}:`, error);
      throw error;
    }
  }

  @Process('send-reset-link')
  async handleSendResetLink(job: Job<{ email: string; resetLink: string }>) {
    console.log(`Processing send-reset-link job... Email: ${job.data.email}`);
    try {
      await this.mailService.sendResetLink(job.data.email, job.data.resetLink);
      console.log(`Reset link sent to ${job.data.email}`);
    } catch (error) {
      console.error(`Failed to send reset link to ${job.data.email}:`, error);
      throw error;
    }
  }
}
