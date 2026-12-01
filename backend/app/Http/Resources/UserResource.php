<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The signed-in advisor, in the shape the React app expects (src/types/index.ts → User):
 * { id, name, email, role, agentCode } plus profile fields used by Settings.
 *
 * @mixin User
 */
class UserResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => (string) $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'role' => $this->role,
            'agentCode' => $this->agent_code ?? '',
            'phone' => $this->phone,
            'agency' => $this->agency,
            'licenseNo' => $this->license_no,
            'twoFactorEnabled' => $this->hasTwoFactor(),
        ];
    }
}
