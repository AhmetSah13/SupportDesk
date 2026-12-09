import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../generated/prisma/enums';

export class CreateOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;
}

export class AddMemberDto {
  /** Email of an existing registered user. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @IsEnum(Role)
  role: Role;
}

export class UpdateMemberRoleDto {
  @IsEnum(Role)
  role: Role;
}
