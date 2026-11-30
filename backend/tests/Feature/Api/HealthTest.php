<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class HealthTest extends TestCase
{
    use RefreshDatabase;

    public function test_health_reports_ok_with_database_status(): void
    {
        $this->getJson('/api/v1/health')
            ->assertOk()
            ->assertJsonPath('data.status', 'ok')
            ->assertJsonPath('data.apiVersion', 'v1')
            ->assertJsonPath('data.database.status', 'ok')
            ->assertJsonPath('data.timezone', 'Asia/Manila');
    }

    public function test_health_never_reveals_connection_details(): void
    {
        $body = $this->getJson('/api/v1/health')->getContent();

        foreach (['password', 'username', '127.0.0.1', 'financial_advisor_crm', 'root'] as $secret) {
            $this->assertStringNotContainsStringIgnoringCase($secret, $body);
        }
    }

    public function test_api_responses_carry_security_headers(): void
    {
        $this->getJson('/api/v1/health')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertHeaderMissing('X-Powered-By');
        $this->assertStringContainsString('no-store', (string) $this->getJson('/api/v1/health')->headers->get('Cache-Control'));
    }
}
