import {
  Controller,
  Post,
  Body,
  Req,
  Get,
  UseGuards,
  UsePipes,
  ValidationPipe,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guard/jwt-auth.guard';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { SuperAdminRegisterGuard } from '../../common/guard/superadmin-register.guard';
import { Role } from '../../common/enums/role.enum';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // ---------------- REGISTER ----------------
  @Post('register')
  @UsePipes(new ValidationPipe({ whitelist: true }))
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

 // ---------------- Superadmin registration ----------------
@UseGuards(SuperAdminRegisterGuard)
@Post('superadmin-register')
@UsePipes(new ValidationPipe({ whitelist: true }))
async superadminRegister(@Body() dto: RegisterDto) {
  // 1️⃣ Register user using existing flow
  await this.authService.register(dto);

  // 2️⃣ Fetch newly created user
  const user = await this.authService['prisma'].user.findFirst({
    where: {
      OR: [
        { email: dto.email },
        { phone: dto.phone },
      ],
    },
  });

  if (!user) {
    throw new UnauthorizedException('User creation failed');
  }

  // 3️⃣ Upgrade role to SUPER_ADMIN
  await this.authService['prisma'].user.update({
    where: { id: user.id },
    data: {
      role: Role.SUPER_ADMIN,
      isVerified: true,
    },
  });

  return {
    message: 'Superadmin registered successfully',
    identifier: dto.email ?? dto.phone,
  };
}

  // ---------------- LOGIN (SEND OTP) ----------------
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.sendLoginOtp(dto);
  }

  // ---------------- VERIFY OTP ----------------
  @Post('verify')
  verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: any) {
    const meta = { ip: req.ip, ua: req.get('user-agent') };
    return this.authService.verifyOtp(dto, meta);
  }

  // ---------------- REFRESH TOKEN ----------------
  @Post('refresh-token')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto);
  }

  // ---------------- LOGOUT ----------------
  @Post('logout')
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto);
  }

  // ---------------- FORGOT PASSWORD ----------------
  @Post('forgot-password')
  forgotPassword(@Body('email') email: string) {
    return this.authService.forgotPassword(email);
  }

  // ---------------- RESET PASSWORD ----------------
  @Post('reset-password')
  resetPassword(
    @Body('token') token: string,
    @Body('newPassword') newPassword: string,
  ) {
    return this.authService.resetPassword(token, newPassword);
  }

  // ---------------- GET CURRENT USER ----------------
  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() req: any) {
    return req.user;
  }
}
