import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { getEnv } from '../../common/config/env.config';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface VerificationEmailInput {
  to: string;
  name: string;
  token: string;
}

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  token: string;
}

export interface CompanyInvitationEmailInput {
  to: string;
  companyName: string;
  inviterName: string;
  roleName: string;
  token: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly appUrl: string;

  constructor() {
    const env = getEnv();
    this.fromAddress = env.SMTP_FROM;
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: false,
      ...(env.SMTP_USER && env.SMTP_PASS
        ? {
            auth: {
              user: env.SMTP_USER,
              pass: env.SMTP_PASS,
            },
          }
        : {}),
    });
  }

  async sendVerificationEmail(input: VerificationEmailInput): Promise<void> {
    const verifyUrl = `${this.appUrl}/verify-email?token=${encodeURIComponent(input.token)}`;
    const safeName = escapeHtml(input.name);
    const safeUrl = escapeHtml(verifyUrl);

    await this.transporter.sendMail({
      from: this.fromAddress,
      to: input.to,
      subject: 'Verify your BusinessFlow + RoutePulse email address',
      text: `Hi ${input.name},\n\nVerify your email address to activate your account:\n${verifyUrl}\n\nIf you did not create an account, you can safely ignore this email.`,
      html: `<p>Hi ${safeName},</p><p>Verify your email address to activate your BusinessFlow + RoutePulse account:</p><p><a href="${safeUrl}">Verify email address</a></p><p>Or open: ${safeUrl}</p>`,
    });
    this.logger.debug(`Sent verification email to ${input.to}`);
  }

  async sendPasswordResetEmail(input: PasswordResetEmailInput): Promise<void> {
    const resetUrl = `${this.appUrl}/reset-password?token=${encodeURIComponent(input.token)}`;
    const safeName = escapeHtml(input.name);
    const safeUrl = escapeHtml(resetUrl);

    await this.transporter.sendMail({
      from: this.fromAddress,
      to: input.to,
      subject: 'Reset your BusinessFlow + RoutePulse password',
      text: `Hi ${input.name},\n\nReset your password using this single-use link:\n${resetUrl}\n\nIf you did not request a password reset, you can safely ignore this email.`,
      html: `<p>Hi ${safeName},</p><p>Reset your password using this single-use link:</p><p><a href="${safeUrl}">Reset password</a></p><p>Or open: ${safeUrl}</p>`,
    });
    this.logger.debug(`Sent password reset email to ${input.to}`);
  }

  async sendCompanyInvitationEmail(input: CompanyInvitationEmailInput): Promise<void> {
    const acceptUrl = `${this.appUrl}/invitations/accept?token=${encodeURIComponent(input.token)}`;
    const safeCompany = escapeHtml(input.companyName);
    const safeInviter = escapeHtml(input.inviterName);
    const safeRole = escapeHtml(input.roleName);
    const safeUrl = escapeHtml(acceptUrl);

    await this.transporter.sendMail({
      from: this.fromAddress,
      to: input.to,
      subject: `You are invited to join ${input.companyName} on BusinessFlow + RoutePulse`,
      text: `${input.inviterName} invited you to join ${input.companyName} as ${input.roleName}.\n\nAccept invitation:\n${acceptUrl}`,
      html: `<p><strong>${safeInviter}</strong> invited you to join <strong>${safeCompany}</strong> as <strong>${safeRole}</strong>.</p><p><a href="${safeUrl}">Accept invitation</a></p><p>Or open: ${safeUrl}</p>`,
    });
    this.logger.debug(`Sent company invitation email to ${input.to}`);
  }
}
